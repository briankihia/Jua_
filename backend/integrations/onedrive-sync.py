#!/usr/bin/env python3
"""
Python Script to sync files from a Microsoft OneDrive folder to Kuzana-Brain.

Uses Microsoft Graph API with Application/Client Credentials flow.
Requires:
  - An Azure AD App Registration (Daemon app) with `Files.Read.All` permissions.
  - Client ID, Client Secret, and Tenant ID.
"""
import os
import sys
import argparse
import requests

def get_ms_graph_token(tenant_id, client_id, client_secret):
    url = f"https://login.microsoftonline.com/{tenant_id}/oauth2/v2.0/token"
    headers = {"Content-Type": "application/x-www-form-urlencoded"}
    data = {
        "grant_type": "client_credentials",
        "client_id": client_id,
        "client_secret": client_secret,
        "scope": "https://graph.microsoft.com/.default"
    }
    r = requests.post(url, headers=headers, data=data, timeout=10)
    r.raise_for_status()
    return r.json().get("access_token")

def traverse_onedrive_folder(graph_token, drive_id, folder_path, current_rel_path, sync_files):
    # Construct MS Graph API children listing endpoint
    if not folder_path or folder_path == "/":
        url = f"https://graph.microsoft.com/v1.0/drives/{drive_id}/root/children"
    else:
        url = f"https://graph.microsoft.com/v1.0/drives/{drive_id}/root:/{folder_path.strip('/')}:/children"

    headers = {"Authorization": f"Bearer {graph_token}"}
    r = requests.get(url, headers=headers, timeout=15)
    r.raise_for_status()
    items = r.json().get("value", [])

    for item in items:
        name = item["name"]
        # Skip hidden files/directories
        if name.startswith("."):
            continue

        if "folder" in item:
            # Recurse into subfolder
            sub_path = f"{folder_path.rstrip('/')}/{name}"
            sub_rel = f"{current_rel_path.rstrip('/')}/{name}" if current_rel_path else name
            traverse_onedrive_folder(graph_token, drive_id, sub_path, sub_rel, sync_files)
        elif "file" in item:
            # Check if text or markdown
            if name.lower().endswith((".md", ".txt", ".markdown")):
                download_url = item.get("@microsoft.graph.downloadUrl")
                if download_url:
                    content_res = requests.get(download_url, timeout=15)
                    content_res.raise_for_status()
                    content = content_res.text
                    
                    rel_file_path = f"{current_rel_path.rstrip('/')}/{name}" if current_rel_path else name
                    sync_files.append({
                        "path": rel_file_path,
                        "content": content
                    })

def main():
    parser = argparse.ArgumentParser(description="Sync a OneDrive folder to Kuzana-Brain via Microsoft Graph API.")
    parser.add_argument("--client-id", required=True, help="Azure AD Client (App) ID")
    parser.add_argument("--client-secret", required=True, help="Azure AD Client Secret")
    parser.add_argument("--tenant-id", required=True, help="Azure AD Tenant (Directory) ID")
    parser.add_argument("--drive-id", required=True, help="Target OneDrive/SharePoint Drive ID")
    parser.add_argument("--folder-path", default="/", help="Path inside the OneDrive drive (e.g. /Wiki)")
    parser.add_argument("--kuzana-url", default="http://localhost:8000", help="Kuzana-Brain backend API URL")
    parser.add_argument("--token", required=True, help="Static sync token to authenticate with Kuzana-Brain")

    args = parser.parse_args()

    print("Authenticating with Microsoft Identity Platform...")
    try:
        graph_token = get_ms_graph_token(args.tenant_id, args.client_id, args.client_secret)
        print("Microsoft Graph authenticated successfully!")
    except Exception as e:
        print(f"Error authenticating with Microsoft: {e}")
        sys.exit(1)

    sync_files = []
    print(f"Traversing OneDrive folder '{args.folder_path}'...")
    try:
        traverse_onedrive_folder(graph_token, args.drive_id, args.folder_path, "", sync_files)
        print(f"Found {len(sync_files)} markdown/text files in OneDrive.")
    except Exception as e:
        print(f"Error fetching files from OneDrive: {e}")
        sys.exit(1)

    if not sync_files:
        print("No files found to sync.")
        sys.exit(0)

    print("Syncing files to Kuzana-Brain...")
    headers = {
        "Authorization": f"Bearer {args.token}",
        "Content-Type": "application/json"
    }
    sync_url = f"{args.kuzana_url.rstrip('/')}/sync/vault"
    try:
        r = requests.post(sync_url, headers=headers, json={"files": sync_files}, timeout=30)
        r.raise_for_status()
        res = r.json()
        print(f"Success! Synced {res.get('synced_count')} files.")
        print(f"Updated document IDs: {res.get('updated_doc_ids', [])}")
    except Exception as e:
        print(f"Error syncing to Kuzana-Brain: {e}")
        sys.exit(1)

if __name__ == "__main__":
    main()
