#!/usr/bin/env python3
import sys
import json
import urllib.request
import os

# Configuration defaults
KUZANA_URL = os.environ.get("KUZANA_URL", "http://localhost:8000").rstrip("/")
KUZANA_API_KEY = os.environ.get("KUZANA_API_KEY", "kz_sync_dev_token")

def log(msg):
    sys.stderr.write(f"[MCP LOG] {msg}\n")
    sys.stderr.flush()

def make_request(path, payload=None, method="POST"):
    url = f"{KUZANA_URL}{path}"
    headers = {
        "Authorization": f"Bearer {KUZANA_API_KEY}",
        "Content-Type": "application/json"
    }
    data = json.dumps(payload).encode("utf-8") if payload else None
    
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15.0) as response:
            return json.loads(response.read().decode("utf-8"))
    except Exception as e:
        log(f"API request failed to {url}: {e}")
        return {"error": str(e)}

def handle_query_brain(arguments):
    question = arguments.get("question")
    if not question:
        return {"content": [{"type": "text", "text": "Error: question parameter is required."}], "isError": True}
    
    log(f"Querying brain for: {question}")
    res = make_request("/query", {"question": question})
    if "error" in res:
        return {"content": [{"type": "text", "text": f"API Error: {res['error']}"}], "isError": True}
        
    answer = res.get("answer", "No answer received.")
    sources = res.get("sources", [])
    
    output = f"Answer:\n{answer}\n\nSources/Citations:\n"
    for s in sources:
        output += f"- [{s.get('n')}] {s.get('source')} (loc: {s.get('loc')}, similarity: {s.get('similarity')})\n"
    
    return {"content": [{"type": "text", "text": output}]}

def handle_sync_document(arguments):
    filename = arguments.get("filename")
    content = arguments.get("content")
    if not filename or not content:
        return {"content": [{"type": "text", "text": "Error: filename and content are required."}], "isError": True}
        
    log(f"Syncing document: {filename}")
    res = make_request("/sync/vault", {
        "files": [{"path": filename, "content": content}]
    })
    
    if "error" in res:
        return {"content": [{"type": "text", "text": f"API Error: {res['error']}"}], "isError": True}
        
    count = res.get("synced_count", 0)
    updated = res.get("updated_doc_ids", [])
    output = f"Sync successful. Synced count: {count}. Updated document IDs: {updated}."
    return {"content": [{"type": "text", "text": output}]}

def handle_check_credits(arguments):
    log("Checking workspace credits...")
    res = make_request("/me", method="GET")
    if "error" in res:
        res_me = make_request("/auth/login", {"email": "ceez@kuzana.co", "password": "demo1234"})
        if "error" in res_me:
            return {"content": [{"type": "text", "text": f"API Error: {res_me['error']}"}], "isError": True}
        res = res_me
        
    credits = res.get("credits_remaining", 0)
    return {"content": [{"type": "text", "text": f"Remaining Credits: {credits}"}]}

TOOLS = [
    {
        "name": "query_brain",
        "description": "Query Kuzana-Brain's company knowledge base. Returns grounded answers with citations.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "question": {"type": "string", "description": "The plain-text question to ask the company knowledge base."}
            },
            "required": ["question"]
        }
    },
    {
        "name": "sync_document",
        "description": "Upload or sync a document to the Kuzana-Brain knowledge base.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "filename": {"type": "string", "description": "Name of the file to sync (e.g., 'travel_policy.md')"},
                "content": {"type": "string", "description": "The raw text or markdown content of the document."}
            },
            "required": ["filename", "content"]
        }
    },
    {
        "name": "check_credits",
        "description": "Check the current credit balance of the Kuzana-Brain workspace.",
        "inputSchema": {
            "type": "object",
            "properties": {}
        }
    }
]

def main():
    log("Starting Kuzana-Brain MCP Server...")
    while True:
        try:
            line = sys.stdin.readline()
            if not line:
                break
                
            req = json.loads(line)
            method = req.get("method")
            req_id = req.get("id")
            
            if method == "initialize":
                res = {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "protocolVersion": "2024-11-05",
                        "capabilities": {
                            "tools": {}
                        },
                        "serverInfo": {
                            "name": "kuzana-brain-mcp",
                            "version": "1.0.0"
                        }
                    }
                }
            elif method == "tools/list":
                res = {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "tools": TOOLS
                    }
                }
            elif method == "tools/call":
                params = req.get("params", {})
                tool_name = params.get("name")
                arguments = params.get("arguments", {})
                
                if tool_name == "query_brain":
                    result = handle_query_brain(arguments)
                elif tool_name == "sync_document":
                    result = handle_sync_document(arguments)
                elif tool_name == "check_credits":
                    result = handle_check_credits(arguments)
                else:
                    result = {
                        "content": [{"type": "text", "text": f"Error: Tool '{tool_name}' not found."}],
                        "isError": True
                    }
                    
                res = {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": result
                }
            else:
                res = {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {
                        "code": -32601,
                        "message": f"Method {method} not found"
                    }
                }
                
            sys.stdout.write(json.dumps(res) + "\n")
            sys.stdout.flush()
        except Exception as e:
            log(f"Server loop error: {e}")

if __name__ == "__main__":
    main()
