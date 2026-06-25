import urllib.request
import json
import time
import threading

def read_sse(url):
    print(f"Connecting to SSE stream: {url}...")
    req = urllib.request.Request(url)
    try:
        response = urllib.request.urlopen(req, timeout=15.0)
        print("Connected! Reading stream...")
        session_id = None
        event_type = ""
        
        while True:
            line = response.readline().decode('utf-8')
            if not line:
                break
            line = line.strip()
            if line.startswith("event:"):
                event_type = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                data_str = line.split(":", 1)[1].strip()
                print(f"\n[SSE Received] Event: '{event_type}', Data: {data_str}")
                
                if event_type == "endpoint":
                    session_id = data_str.split("session_id=")[1]
                    print(f"Extracted Session ID: {session_id}")
                    # Trigger requests from another thread
                    threading.Thread(target=send_mcp_requests, args=(session_id,), daemon=True).start()
                elif event_type == "message":
                    payload = json.loads(data_str)
                    print(f"JSON-RPC Message Result:\n{json.dumps(payload, indent=2)}")
                    if payload.get("id") == 2:
                        print("\n=== End of Test: Verification SUCCESS ===")
                        # Exit test script successfully
                        import os
                        os._exit(0)
    except Exception as e:
        print(f"SSE stream error: {e}")

def send_mcp_requests(session_id):
    time.sleep(1.0)
    # Test 1: list tools
    url = f"http://localhost:8000/mcp/messages?session_id={session_id}&token=kz_sync_dev_token"
    print(f"\nSending tools/list request to {url}...")
    payload = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/list"
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode('utf-8'),
        headers={"Content-Type": "application/json"},
        method="POST"
    )
    try:
        urllib.request.urlopen(req)
        print("tools/list POST completed.")
    except Exception as e:
        print(f"tools/list POST failed: {e}")
        
    time.sleep(1.0)
    # Test 2: call check_credits tool
    print(f"\nSending tools/call (check_credits) request to {url}...")
    payload = {
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/call",
        "params": {
            "name": "check_credits",
            "arguments": {}
        }
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode('utf-8'),
        headers={"Content-Type": "application/json"},
        method="POST"
    )
    try:
        urllib.request.urlopen(req)
        print("tools/call POST completed.")
    except Exception as e:
        print(f"tools/call POST failed: {e}")

if __name__ == "__main__":
    read_sse("http://localhost:8000/mcp/sse?token=kz_sync_dev_token")
