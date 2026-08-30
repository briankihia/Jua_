import os
import json
import shutil
import tempfile
import asyncio
from byoc_agent.rag_engine import (
    parse_frontmatter,
    match_manifest_rules,
    infer_subfolder_metadata,
    resolve_hybrid_metadata,
    is_chunk_authorized,
    BYOCRAGEngine,
)

def test_frontmatter_parsing():
    doc_with_fm = '---\nvisibility: department\ndepartment: IT\ndepartment_id: 3\n---\n# Server Guide\nThis is the internal server guide.'
    fm, clean = parse_frontmatter(doc_with_fm)
    assert fm['visibility'] == 'department'
    assert fm['department'] == 'IT'
    assert fm['department_id'] == 3
    assert '# Server Guide' in clean

def test_manifest_rules():
    manifest = {
        'rules': [
            {'pattern': 'it_*', 'visibility': 'department', 'department': 'IT', 'department_id': 3},
            {'pattern': '*_audit*', 'visibility': 'management'},
        ],
        'overrides': {
            'custom_secret.pdf': {'visibility': 'private', 'uploader_id': 99}
        }
    }
    match1 = match_manifest_rules('it_vpn_guide.docx', manifest)
    assert match1 is not None and match1['visibility'] == 'department' and match1['department'] == 'IT'

    match2 = match_manifest_rules('q4_audit_report.xlsx', manifest)
    assert match2 is not None and match2['visibility'] == 'management'

    match3 = match_manifest_rules('custom_secret.pdf', manifest)
    assert match3 is not None and match3['visibility'] == 'private' and match3['uploader_id'] == 99

    assert match_manifest_rules('random_notes.txt', manifest) is None

def test_subfolder_inference():
    folder1 = infer_subfolder_metadata('departments/sales/pitch.pptx')
    assert folder1 is not None and folder1['visibility'] == 'department' and folder1['department'] == 'sales'

    folder2 = infer_subfolder_metadata('management/q4_budget.xlsx')
    assert folder2 is not None and folder2['visibility'] == 'management'

    folder3 = infer_subfolder_metadata('users/user_12/scratch.txt')
    assert folder3 is not None and folder3['visibility'] == 'private' and folder3['uploader_id'] == 12

    folder4 = infer_subfolder_metadata('personal/kyle@acme.com/goals.txt')
    assert folder4 is not None and folder4['visibility'] == 'private' and folder4['owner_email'] == 'kyle@acme.com'

def test_hybrid_hierarchy():
    doc_with_fm = '---\nvisibility: department\ndepartment: IT\ndepartment_id: 3\n---\n# Server Guide'
    manifest = {'rules': [{'pattern': 'departments/sales/special_*', 'visibility': 'management'}]}

    meta1, _ = resolve_hybrid_metadata('it_guide.md', doc_with_fm, manifest)
    assert meta1['visibility'] == 'department' and meta1['department'] == 'IT'

    meta2, _ = resolve_hybrid_metadata('departments/sales/special_lead.txt', 'some content', manifest)
    assert meta2['visibility'] == 'management'

    meta3, _ = resolve_hybrid_metadata('departments/hr/policy.md', 'no frontmatter', {})
    assert meta3['visibility'] == 'department' and meta3['department'] == 'hr'

    meta4, _ = resolve_hybrid_metadata('random_file.pdf', 'plain content', {})
    assert meta4['visibility'] == 'workspace'

def test_rbac_authorization():
    ws_chunk = {'visibility': 'workspace', 'text': 'company holiday'}
    it_chunk = {'visibility': 'department', 'department': 'IT', 'department_id': 3, 'text': 'vpn keys'}
    sales_chunk = {'visibility': 'department', 'department': 'Sales', 'department_id': 2, 'text': 'pipeline'}
    mgmt_chunk = {'visibility': 'management', 'text': 'ceo salary'}
    kyle_private = {'visibility': 'private', 'uploader_id': 12, 'owner_email': 'kyle@acme.com', 'text': 'kyle note'}
    alice_private = {'visibility': 'private', 'uploader_id': 5, 'owner_email': 'alice@acme.com', 'text': 'alice note'}

    kyle_ctx = {'user_id': 12, 'role': 'member', 'department_id': 3, 'department_name': 'IT', 'email': 'kyle@acme.com'}
    alice_ctx = {'user_id': 5, 'role': 'member', 'department_id': 2, 'department_name': 'Sales', 'email': 'alice@acme.com'}
    admin_ctx = {'user_id': 1, 'role': 'admin', 'department_id': None, 'department_name': None, 'email': 'admin@acme.com'}

    assert is_chunk_authorized(ws_chunk, kyle_ctx, 'workspace') is True
    assert is_chunk_authorized(it_chunk, kyle_ctx, 'workspace') is True
    assert is_chunk_authorized(sales_chunk, kyle_ctx, 'workspace') is False
    assert is_chunk_authorized(mgmt_chunk, kyle_ctx, 'workspace') is False
    assert is_chunk_authorized(kyle_private, kyle_ctx, 'workspace') is True
    assert is_chunk_authorized(alice_private, kyle_ctx, 'workspace') is False

    assert is_chunk_authorized(sales_chunk, alice_ctx, 'workspace') is True
    assert is_chunk_authorized(it_chunk, alice_ctx, 'workspace') is False
    assert is_chunk_authorized(kyle_private, alice_ctx, 'workspace') is False
    assert is_chunk_authorized(alice_private, alice_ctx, 'workspace') is True

    assert is_chunk_authorized(ws_chunk, admin_ctx, 'workspace') is True
    assert is_chunk_authorized(it_chunk, admin_ctx, 'workspace') is True
    assert is_chunk_authorized(sales_chunk, admin_ctx, 'workspace') is True
    assert is_chunk_authorized(mgmt_chunk, admin_ctx, 'workspace') is True
    assert is_chunk_authorized(kyle_private, admin_ctx, 'workspace') is False

    assert is_chunk_authorized(it_chunk, kyle_ctx, 'department') is True
    assert is_chunk_authorized(ws_chunk, kyle_ctx, 'department') is False
    assert is_chunk_authorized(kyle_private, kyle_ctx, 'department') is False

    assert is_chunk_authorized(kyle_private, kyle_ctx, 'private') is True
    assert is_chunk_authorized(ws_chunk, kyle_ctx, 'private') is False
    assert is_chunk_authorized(it_chunk, kyle_ctx, 'private') is False

def test_end_to_end_indexing_and_query_stream():
    tmp_dir = tempfile.mkdtemp()
    docs_dir = os.path.join(tmp_dir, 'docs')
    data_dir = os.path.join(tmp_dir, 'data')
    os.makedirs(docs_dir, exist_ok=True)
    os.makedirs(data_dir, exist_ok=True)

    try:
        # 1. Write a company workspace document
        with open(os.path.join(docs_dir, 'holiday_policy.md'), 'w', encoding='utf-8') as f:
            f.write('# Company Holidays\nEmployees get 20 vacation days annually.')

        # 2. Write an IT department file using YAML frontmatter
        with open(os.path.join(docs_dir, 'vpn_specs.md'), 'w', encoding='utf-8') as f:
            f.write('---\nvisibility: department\ndepartment: IT\ndepartment_id: 3\n---\n# VPN Specs\nWireguard keys are stored in Vault.')

        # 3. Write a Management document classified via manifest.json
        with open(os.path.join(docs_dir, 'q4_executive_audit.txt'), 'w', encoding='utf-8') as f:
            f.write('Executive Board compensation and bonuses.')

        with open(os.path.join(docs_dir, 'manifest.json'), 'w', encoding='utf-8') as f:
            json.dump({'rules': [{'pattern': '*_executive_*', 'visibility': 'management'}]}, f)

        # 4. Write a private user document in subfolder
        user_folder = os.path.join(docs_dir, 'users', 'user_12')
        os.makedirs(user_folder, exist_ok=True)
        with open(os.path.join(user_folder, 'my_diary.txt'), 'w', encoding='utf-8') as f:
            f.write('Kyle personal goals and notes.')

        # Initialize engine & index
        engine = BYOCRAGEngine(data_dir=data_dir, docs_dir=docs_dir)
        total_indexed = engine.scan_and_index_docs()
        assert total_indexed == 4

        # Query as Kyle (IT dept, user_id=12)
        async def run_queries():
            kyle_ctx = {'user_id': 12, 'name': 'Kyle', 'role': 'member', 'department_id': 3, 'department_name': 'IT', 'email': 'kyle@acme.com'}
            
            # Kyle asks about VPN
            events = []
            async for ev_type, content, extra in engine.query_stream('Wireguard VPN', user_context=kyle_ctx, scope='workspace'):
                if ev_type == 'done':
                    events.append(extra)
            assert len(events) == 1
            sources = events[0].get('sources', [])
            assert any(s['source'] == 'vpn_specs.md' for s in sources)

            # Kyle asks about executive bonuses (management only) -> should NOT get executive audit
            events = []
            async for ev_type, content, extra in engine.query_stream('Executive Board bonuses', user_context=kyle_ctx, scope='workspace'):
                if ev_type == 'done':
                    events.append(extra)
            sources = events[0].get('sources', [])
            assert not any(s['source'] == 'q4_executive_audit.txt' for s in sources)

            # Kyle queries personal notes
            events = []
            async for ev_type, content, extra in engine.query_stream('Kyle personal goals', user_context=kyle_ctx, scope='private'):
                if ev_type == 'done':
                    events.append(extra)
            sources = events[0].get('sources', [])
            assert any('my_diary.txt' in s['source'] for s in sources)

        asyncio.run(run_queries())

    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

def test_null_byte_sanitization():
    tmp_dir = tempfile.mkdtemp()
    docs_dir = os.path.join(tmp_dir, 'docs')
    data_dir = os.path.join(tmp_dir, 'data')
    os.makedirs(docs_dir, exist_ok=True)
    os.makedirs(data_dir, exist_ok=True)

    try:
        # Write a document containing NUL (0x00) characters
        with open(os.path.join(docs_dir, 'corrupt_doc.txt'), 'w', encoding='utf-8') as f:
            f.write('Corrupted\x00 null byte document\x00 content for testing.')

        engine = BYOCRAGEngine(data_dir=data_dir, docs_dir=docs_dir)
        total_indexed = engine.scan_and_index_docs()
        assert total_indexed == 1

        for doc in engine.vector_store.docs:
            assert '\x00' not in doc['text']

        async def run_query():
            ctx = {'user_id': 1, 'name': 'Tester', 'role': 'member', 'email': 'test@acme.com'}
            async for ev_type, content, extra in engine.query_stream('Corrupted document', user_context=ctx):
                if ev_type == 'token':
                    assert '\x00' not in content
                elif ev_type == 'done':
                    sources = extra.get('sources', [])
                    for s in sources:
                        assert '\x00' not in s['snippet']
                        assert '\x00' not in s['source']
                        assert '\x00' not in s['loc']

        asyncio.run(run_query())

    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

def test_extract_file_content_pdf():
    tmp_dir = tempfile.mkdtemp()
    try:
        from byoc_agent.rag_engine import extract_file_content
        # Test text file
        txt_path = os.path.join(tmp_dir, 'sample.txt')
        with open(txt_path, 'w', encoding='utf-8') as f:
            f.write('Sample plain text content')
        assert extract_file_content(txt_path) == 'Sample plain text content'

        # Test PDF extraction using pypdf writer
        try:
            import pypdf
            from pypdf import PdfWriter
            writer = PdfWriter()
            writer.add_blank_page(width=72, height=72)
            pdf_path = os.path.join(tmp_dir, 'sample.pdf')
            with open(pdf_path, 'wb') as f:
                writer.write(f)
            extracted = extract_file_content(pdf_path)
            assert isinstance(extracted, str)
        except ImportError:
            pass
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

if __name__ == '__main__':
    test_frontmatter_parsing()
    test_manifest_rules()
    test_subfolder_inference()
    test_hybrid_hierarchy()
    test_rbac_authorization()
    test_end_to_end_indexing_and_query_stream()
    test_null_byte_sanitization()
    test_extract_file_content_pdf()
    print('All tests completed successfully!')
