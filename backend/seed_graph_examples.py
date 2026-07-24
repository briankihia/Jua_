import os
from sqlmodel import select
from app.db import get_session
from app.models import Document, Workspace, User, Department
from app import rag
from app.main import resolve_all_workspace_links

def seed_sample_graph_documents():
    with get_session() as session:
        jua = session.exec(select(Workspace).where(Workspace.name == "Jua")).first()
        if not jua:
            print("Workspace Jua not found.")
            return

        ceez = session.exec(select(User).where(User.email == "ceez@jua.co")).first()
        uploader_id = ceez.id if ceez else 1

        # 4 Interconnected Demo Documents
        demo_files = [
            {
                "filename": "project_titan_overview.md",
                "visibility": "workspace",
                "content": """# Project Titan Architectural Overview

Project Titan is the flagship infrastructure initiative led by Kyle and the IT Team for the Avax Network integration.

## Key Guidelines
- All systems in Project Titan must adhere strictly to [[security_policy_v2.md]].
- Authorization requires Security Level 3 clearance and approval from Kyle.
- Financial budgets are managed under the Finance Department.
"""
            },
            {
                "filename": "security_policy_v2.md",
                "visibility": "department",
                "content": """# Corporate Security Policy (Version 2)

This document establishes organizational security controls across all departments, including Project Titan and IT infrastructure.

## Requirements
- Access to server rooms requires Security Level 3 clearance.
- Physical keycard access instructions are documented in [[keycard_access_sop.md]].
- All incidents must be reported directly to Kyle and the IT Helpdesk.
"""
            },
            {
                "filename": "keycard_access_sop.md",
                "visibility": "workspace",
                "content": """# Keycard Access Standard Operating Procedure

This SOP outlines physical security procedures for building access and server facilities for Security Level 3 personnel.

## Operational Steps
- Badges must be scanned at entry points for all Project Titan team members.
- Lost badges must be reported immediately to Kyle or the IT Helpdesk.
- Cross-referenced with corporate security rules under Security Level 3.
"""
            },
            {
                "filename": "datacenter_backup_guide.md",
                "visibility": "department",
                "content": """# Datacenter Disaster Recovery & Backup Guide

Detailed operational protocol for server replication, data retention, database backup schedules, and failover recovery.

## Security & Compliance
- Server backup logs are restricted to personnel holding Security Level 3 credentials.
- Automatic snapshot synchronization runs nightly across cloud nodes and IT infrastructure.
- Data integrity verification procedures align with corporate disaster recovery guidelines.
"""
            }
        ]

        print("--- Ingesting & Indexing Demo Knowledge Graph Documents ---")
        for df in demo_files:
            existing = session.exec(
                select(Document)
                .where(Document.workspace_id == jua.id)
                .where(Document.source == df["filename"])
            ).first()

            if existing:
                existing.content = df["content"]
                existing.visibility = df["visibility"]
                session.add(existing)
                session.commit()
                session.refresh(existing)
                doc_obj = existing
            else:
                doc_obj = Document(
                    workspace_id=jua.id,
                    uploader_id=uploader_id,
                    source=df["filename"],
                    content=df["content"],
                    visibility=df["visibility"],
                    is_personal=False
                )
                session.add(doc_obj)
                session.commit()
                session.refresh(doc_obj)

            # Index & embed chunks
            rag.index_document(
                doc_id=doc_obj.id,
                workspace_id=jua.id,
                uploader_id=uploader_id,
                source=df["filename"],
                visibility=df["visibility"],
                is_personal=False,
                text=df["content"]
            )

            print(f"Indexed document: {df['filename']} (ID: {doc_obj.id})")

        print("--- Resolving Automated Knowledge Graph Edges ---")
        resolve_all_workspace_links(session, jua.id)
        print("--- Seeding Completed Successfully! ---")

if __name__ == "__main__":
    seed_sample_graph_documents()
