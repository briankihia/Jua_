/**
 * Google Apps Script for syncing Google Drive markdown/text files to Kuzana-Brain.
 * 
 * Instructions:
 * 1. Open Google Sheets / Drive and create a new Google Apps Script.
 * 2. Paste this code into the editor.
 * 3. Replace the KUZANA_URL, SYNC_TOKEN, and DRIVE_FOLDER_ID values below.
 * 4. Run `syncVaultToKuzana` manually to test.
 * 5. Add a Trigger (clock icon in left sidebar) to run `syncVaultToKuzana` hourly.
 */

const KUZANA_URL = "https://your-kuzana-url-onrender.com"; // Replace with your backend URL
const SYNC_TOKEN = "kz_sync_dev_token"; // Replace with your static sync token
const DRIVE_FOLDER_ID = "YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE"; // Replace with your folder ID

function syncVaultToKuzana() {
  Logger.log("Starting Kuzana-Brain sync from Google Drive...");
  const folder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
  const syncFiles = [];
  
  // Recursively collect markdown and text files
  traverseFolder(folder, "", syncFiles);
  
  if (syncFiles.length === 0) {
    Logger.log("No notes found to sync.");
    return;
  }
  
  Logger.log("Found " + syncFiles.length + " files. Syncing to Kuzana...");
  
  const url = KUZANA_URL.replace(/\/$/, "") + "/sync/vault";
  const payload = JSON.stringify({
    files: syncFiles
  });
  
  const options = {
    method: "post",
    contentType: "application/json",
    headers: {
      "Authorization": "Bearer " + SYNC_TOKEN
    },
    payload: payload,
    muteHttpExceptions: true
  };
  
  try {
    const response = UrlFetchApp.fetch(url, options);
    const responseCode = response.getResponseCode();
    const responseText = response.getContentText();
    
    if (responseCode === 200) {
      const res = JSON.parse(responseText);
      Logger.log("Sync complete! Synced: " + res.synced_count + " files. Updated document IDs: " + JSON.stringify(res.updated_doc_ids));
    } else {
      Logger.log("Error syncing: HTTP " + responseCode + " - " + responseText);
    }
  } catch (err) {
    Logger.log("Execution error: " + err.toString());
  }
}

/**
 * Helper function to walk folder structure recursively
 */
function traverseFolder(folder, currentPath, fileList) {
  // 1. Process files in current folder
  const files = folder.getFiles();
  while (files.hasNext()) {
    const file = files.next();
    const name = file.getName();
    const mime = file.getMimeType();
    
    // Check if markdown or text file
    if (name.endsWith(".md") || name.endsWith(".txt") || name.endsWith(".markdown") || mime === "text/markdown" || mime === "text/plain") {
      const content = file.getAs("text/plain").getDataAsString();
      const relativePath = currentPath ? currentPath + "/" + name : name;
      fileList.push({
        path: relativePath,
        content: content
      });
    }
  }
  
  // 2. Recurse into subfolders
  const subfolders = folder.getFolders();
  while (subfolders.hasNext()) {
    const subfolder = subfolders.next();
    const name = subfolder.getName();
    
    // Skip hidden folders (e.g. .obsidian config folders)
    if (!name.startsWith(".")) {
      const relativePath = currentPath ? currentPath + "/" + name : name;
      traverseFolder(subfolder, relativePath, fileList);
    }
  }
}
