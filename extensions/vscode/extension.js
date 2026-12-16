'use strict';
const { sendToOrca, socketPathFor } = require('./send');

/**
 * Sends the primary selection's text and the editor's language id to ORCA, and nothing else: no file name, path or workspace.
 * `send` is a parameter so a test can use a stand-in; the command itself only ever calls `sendToOrca`.
 */
async function sendSelection(vscode, send = sendToOrca) {
  const editor = vscode.window.activeTextEditor;
  const text = editor ? editor.document.getText(editor.selection) : '';
  if (!editor || text.trim() === '') {
    void vscode.window.showInformationMessage('Select some text first, then send it to ORCA.');
    return;
  }
  const setting = vscode.workspace.getConfiguration('orcaSend').get('socketPath');
  const reply = await send(socketPathFor(process.env, setting), { text, language: editor.document.languageId });
  if (reply.ok) void vscode.window.showInformationMessage('Sent to ORCA. It waits in her chat until you press Send there.');
  else void vscode.window.showWarningMessage(`ORCA: ${reply.reason}`);
}

function activate(context, vscode = require('vscode')) {
  context.subscriptions.push(vscode.commands.registerCommand('orcaSend.sendSelection', () => sendSelection(vscode)));
}

function deactivate() {}

module.exports = { activate, deactivate, sendSelection };
