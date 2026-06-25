#!/usr/bin/env python3
"""
Agent Autopay Simulator for Kuzana-Brain.

This script demonstrates an end-to-end agentic workflow:
1. It registers an agent API key and a webhook subscription for `credits.low` pointing to a local HTTP server.
2. It starts the local HTTP server to act as the agent's listener.
3. It sets the workspace's credits to 5 to simulate a low-credit environment.
4. It executes a query to trigger the `credits.low` webhook.
5. The agent listener receives the webhook, signs a simulated Fuji USDC payment (`0xmock_pay_15.0`),
   and submits it to Kuzana-Brain.
6. The workspace's credits are successfully topped up by the agent.
7. The script cleans up and exits.
"""

import sys
import os
import json
import time
import urllib.request
import threading
from http.server import HTTPServer, BaseHTTPRequestHandler

# Load environment variables from .env
try:
    import dotenv
    dotenv.load_dotenv()
except ImportError:
    pass

KUZANA_URL = os.environ.get("KUZANA_URL", "http://localhost:8000").rstrip("/")
SYNC_TOKEN = os.environ.get("KUZANA_SYNC_TOKEN", "kz_sync_dev_token")

# Global state to communicate between HTTP thread and main thread
webhook_received = threading.Event()
webhook_payload = {}
agent_api_key = None

def set_credits_via_db(workspace_id, credits):
    db_url = os.environ.get("DB_URL", "sqlite:///jua.db")
    if db_url.startswith("postgresql://") or db_url.startswith("postgres://"):
        log(f"Connecting to remote PostgreSQL database to set credits to {credits}...")
        import psycopg2
        conn = psycopg2.connect(db_url)
        cursor = conn.cursor()
        cursor.execute("UPDATE workspace SET credit_balance = %s WHERE id = %s", (credits, workspace_id))
        conn.commit()
        cursor.close()
        conn.close()
    else:
        log(f"Connecting to local SQLite database to set credits to {credits}...")
        import sqlite3
        db_file = db_url.split("///")[-1] if "///" in db_url else "jua.db"
        conn = sqlite3.connect(db_file)
        cursor = conn.cursor()
        cursor.execute("UPDATE workspace SET credit_balance = ? WHERE id = ?", (credits, workspace_id))
        conn.commit()
        cursor.close()
        conn.close()

def log(msg):
    print(f"[SIMULATOR] {msg}")
    sys.stdout.flush()

def api_call(path, payload=None, token=SYNC_TOKEN, method="POST"):
    url = f"{KUZANA_URL}{path}"
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json"
    }
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=45.0) as res:
            return json.loads(res.read().decode("utf-8"))
    except Exception as e:
        log(f"Request to {url} failed: {e}")
        return {"error": str(e)}

class WebhookHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Suppress standard logging to keep terminal output clean
        return

    def do_POST(self):
        content_length = int(self.headers['Content-Length'])
        post_data = self.rfile.read(content_length)
        payload = json.loads(post_data.decode('utf-8'))
        
        log(f"Webhook received on {self.path}!")
        log(f"Event details: {json.dumps(payload, indent=2)}")
        
        global webhook_payload
        webhook_payload = payload
        
        # Respond to server
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(json.dumps({"status": "received"}).encode('utf-8'))
        
        webhook_received.set()

def run_webhook_server(server):
    log("Starting local webhook server on port 9000...")
    try:
        server.serve_forever()
    except Exception as e:
        log(f"Webhook server error: {e}")

def main():
    global agent_api_key
    log("=== Starting Kuzana-Brain Agent Autopay Simulator ===")
    
    # 1. Retrieve current user and workspace context
    log("Fetching user profile...")
    me = api_call("/me", method="GET")
    if "error" in me:
        log("Could not communicate with Kuzana-Brain. Make sure the server is running on http://localhost:8000")
        sys.exit(1)
        
    workspace_id = me.get("workspace", {}).get("id")
    workspace_name = me.get("workspace", {}).get("name")
    log(f"Connected! Workspace Name: '{workspace_name}' (ID: {workspace_id}), Credits: {me.get('credits_remaining')}")
    
    # 2. Register Agent API Key
    log("Creating Agent API Key...")
    key_res = api_call("/agent/api-keys", {"name": "Autopay Simulator Agent", "scopes": "read,write,admin"})
    if "error" in key_res:
        log(f"Failed to create API key: {key_res}")
        sys.exit(1)
        
    agent_api_key = key_res["raw_key"]
    key_id = key_res["id"]
    log(f"Agent API Key created! ID: {key_id}, Token: {agent_api_key[:12]}...")

    # 3. Subscribe to credits.low Webhook
    listener_url = "http://localhost:9000/webhook"
    log(f"Subscribing to 'credits.low' webhook at {listener_url}...")
    sub_res = api_call("/agent/webhooks", {"url": listener_url, "event_type": "credits.low"})
    if "error" in sub_res:
        log(f"Failed to subscribe to webhook: {sub_res}")
        # clean up key
        api_call(f"/agent/api-keys/{key_id}", method="DELETE")
        sys.exit(1)
        
    sub_id = sub_res["id"]
    log(f"Webhook subscription active. ID: {sub_id}")

    # 4. Start Webhook Listener
    server = HTTPServer(('localhost', 9000), WebhookHandler)
    server_thread = threading.Thread(target=run_webhook_server, args=(server,), daemon=True)
    server_thread.start()
    
    # Give server a second to boot up
    time.sleep(1.0)

    try:
        # 5. Set workspace credit balance to 5 directly in the database
        set_credits_via_db(workspace_id, 5)
        log("Credits set successfully via DB. Current balance: 5")

        # 6. Execute a query using the AGENT API KEY to trigger the webhook
        log("Executing query as Agent to trigger webhook...")
        query_res = api_call("/query", {"question": "What is the refund policy?"}, token=agent_api_key)
        if "error" in query_res:
            log(f"Query failed: {query_res}")
            raise Exception("Query failed")
            
        log(f"Query returned answer. Remaining credits: {query_res.get('credits_remaining')}")
        
        # 7. Wait for webhook event to arrive
        log("Waiting for 'credits.low' webhook event...")
        if not webhook_received.wait(timeout=10.0):
            log("Error: Webhook not received within timeout.")
            raise Exception("Webhook timeout")
            
        log("Webhook event captured by local agent listener!")
        
        # 8. Act on the webhook: Execute topup
        log("Agent action: Initiating simulated Fuji USDC transfer of 15.0 USDC...")
        mock_tx_hash = "0xmock_pay_15.0"
        
        log(f"Agent action: Submitting mock tx hash '{mock_tx_hash}' to verify top-up...")
        # Note: topup verify is called using the agent's token
        topup_res = api_call("/topup/verify", {"tx_hash": mock_tx_hash}, token=agent_api_key)
        if "error" in topup_res:
            log(f"Failed to verify topup: {topup_res}")
            raise Exception("Topup verification failed")
            
        log(f"Success! Top-up complete. Credits added: {topup_res.get('credits_added')}, Current Balance: {topup_res.get('credits_remaining')}")

    except Exception as e:
        log(f"Simulation failed due to error: {e}")
    finally:
        # 9. Clean up resources
        log("Cleaning up simulator integrations...")
        log(f"Deleting webhook subscription ID {sub_id}...")
        api_call(f"/agent/webhooks/{sub_id}", method="DELETE")
        
        log(f"Revoking Agent API Key ID {key_id}...")
        api_call(f"/agent/api-keys/{key_id}", method="DELETE")
        
        log("Shutting down local webhook server...")
        server.shutdown()
        server.server_close()
        log("=== Simulation Finished ===")

if __name__ == "__main__":
    main()
