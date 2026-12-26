# Invariants: Companion

The companion is a small Mac program (`companion/`, Swift, no dependencies) that lets other agents on the same Mac, such as Claude Code, start and watch TuffAgent runs. It is optional.

```
Claude Code ─MCP─ tuffagent mcp ─┐
scripts ───────── tuffagent run ─┴─ Unix socket ─ tuffagent (native host) ─ companionbg.js ─ sidepanel.html?run=<id>
```

The browser starts the native host itself when the switch is on, and it ends with the browser. There is no daemon, login item or network port.

1. **Off means off.**
   - The switch (Settings › Agent › Companion) is off by default. Off, there is no native port, no alarm and no `nativeMessaging` permission; ordinary runs take no code path of the companion's.
   - Turning it off stops the runs other agents started, disconnects and gives the permission back.
   - A missing or broken companion is only ever reported in Settings, never during a run.

2. **Who may ask.**
   - The socket is in a folder only the user can open, and the host refuses a peer with another user id.
   - Each agent is paired once, in a window of the extension's own (`pair.html`). The browser keeps a hash of its token. An unpaired agent can only ask to pair and read which browser this is.
   - An agent sees and controls only the runs it started.
   - This keeps out other users, web pages and programs the user didn't agree to. It does not protect against malware already running as the user, which could read the token file.

3. **Whose word counts.**
   - Approvals (pay, send, delete, passwords, uploads from disk) are answered by the user in the browser, never by the calling agent. There is no method for it.
   - Ask before acting is at least "Pay, send, delete" in these runs, even when it is off.
   - The calling agent may answer `ask_user` questions and `request_help`. The user can too, and the first answer counts.
   - The calling agent can lower the user's spending and time caps, never raise them. With no time cap set, a run gets `RUN_MINUTES`.

4. **What goes back.**
   - An answer can hold text from web pages, so the MCP server and the CLI's JSON label it as untrusted.
   - Keys, settings, other chats and other agents' runs are never sent.

5. **Runs.**
   - A run is a page of its own (`sidepanel.html?run=<id>`) in a background tab, like a scheduled task, with a tab of its own to work in. At most `MAX_RUNS` at a time.
   - The page holds the truth about its run and sends it over a port. If the background script is restarted, the page connects again and sends it afresh.
   - `wait` answers at once for something the agent hasn't been told yet, and otherwise when something changes or its time is up, so a waiting agent never spins.
