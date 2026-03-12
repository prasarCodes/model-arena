export function ChatWindow({
  messages,
  typingTargets,
  selectedTargets,
  prompt,
  setPrompt,
  onSubmit,
  onStop,
  sending,
  settings,
  setSettings,
  mention,
  setMention,
  onInsertMention,
  promptRef,
  availableIds,
  panelOpen,
  setPanelOpen,
  onClearChat,
}) {
  const IconMenu = () => (
    <svg className="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 7H20M4 12H20M4 17H20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )

  const IconSend = () => (
    <svg className="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 12L20 4L15 20L11 13L4 12Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  )

  const IconStop = () => (
    <svg className="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="7" y="7" width="10" height="10" rx="2" stroke="currentColor" strokeWidth="2" />
    </svg>
  )

  const IconTrash = () => (
    <svg className="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 7H19M9 7V5H15V7M8 7V18H16V7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )

  const onKeyDown = (event) => {
    if (mention.open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      const delta = event.key === 'ArrowDown' ? 1 : -1
      setMention((prev) => ({ ...prev, active: (prev.active + delta + prev.options.length) % prev.options.length }))
      return
    }

    if (mention.open && (event.key === 'Tab' || event.key === 'Enter')) {
      event.preventDefault()
      onInsertMention(mention.options[mention.active])
      return
    }

    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      onSubmit()
    }
  }

  const onPromptChange = (text, cursor) => {
    setPrompt(text)
    const before = text.slice(0, cursor)
    const match = before.match(/(^|\s)@([a-zA-Z0-9_-]*)$/)
    if (!match) {
      setMention({ open: false, start: -1, options: [], active: 0 })
      return
    }

    const query = (match[2] || '').toLowerCase()
    const options = availableIds.filter((id) => id.startsWith(query))
    if (!options.length) {
      setMention({ open: false, start: -1, options: [], active: 0 })
      return
    }

    setMention({
      open: true,
      start: cursor - query.length - 1,
      options,
      active: 0,
    })
  }

  return (
    <main className="panel chat-panel">
      <div className="chat-topbar">
        <button type="button" className="icon-btn ghost" onClick={() => setPanelOpen((v) => !v)} aria-label="Toggle models panel">
          <IconMenu />
        </button>
        <div className="chat-topbar-title">Chat</div>
        <button
          type="button"
          className="icon-btn ghost clear-chat-btn has-tooltip"
          onClick={onClearChat}
          aria-label="Clear chat"
          data-tooltip="Clear chat"
        >
          <IconTrash />
        </button>
      </div>
      <div className="messages" id="messages">
        {messages.map((msg, idx) => (
          <div className={`msg ${msg.role}`} key={`${msg.sender}-${idx}`}>
            <div className="sender">{msg.sender}</div>
            <div>{msg.content}</div>
          </div>
        ))}
        {typingTargets.length > 0 && (
          <div className="typing-status">
            <span>{typingTargets.map((x) => `@${x}`).join(', ')} is typing</span>
            <span className="dots"><i /><i /><i /></span>
          </div>
        )}
      </div>

      <section className="composer">
        <div className="composer-main">
          <div className="prompt-wrap">
            <textarea
              ref={promptRef}
              value={prompt}
              onChange={(e) => onPromptChange(e.target.value, e.target.selectionStart)}
              onClick={(e) => onPromptChange(prompt, e.target.selectionStart)}
              onKeyDown={onKeyDown}
              onBlur={() => setTimeout(() => setMention((prev) => ({ ...prev, open: false })), 120)}
              rows={3}
              placeholder="Type message. Enter to send, Shift+Enter for newline."
            />

            {mention.open && (
              <ul className="mention-suggestions">
                {mention.options.map((id, index) => (
                  <li
                    key={id}
                    className={index === mention.active ? 'active' : ''}
                    onMouseDown={(e) => {
                      e.preventDefault()
                      onInsertMention(id)
                    }}
                  >
                    @{id}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="composer-actions">
            <button
              type="button"
              className="icon-only send has-tooltip"
              onClick={onSubmit}
              disabled={sending}
              aria-label="Send"
              data-tooltip="Send"
            >
              <IconSend />
            </button>
            <button
              type="button"
              className="icon-only stop has-tooltip"
              onClick={onStop}
              disabled={!sending}
              aria-label="Stop"
              data-tooltip="Stop"
            >
              <IconStop />
            </button>
          </div>
        </div>

        <div className="relay-controls">
          <label><input type="checkbox" checked={settings.allowRelays} onChange={(e) => setSettings((s) => ({ ...s, allowRelays: e.target.checked }))} /> Allow model-to-model relays</label>
          <label><input type="checkbox" checked={settings.useMaxLimit} onChange={(e) => setSettings((s) => ({ ...s, useMaxLimit: e.target.checked }))} /> Use max relay limit</label>
          <label>Max relay turns <input type="number" min="1" max="50" value={settings.maxChainTurns} disabled={!settings.useMaxLimit} onChange={(e) => setSettings((s) => ({ ...s, maxChainTurns: Number(e.target.value) || 3 }))} /></label>
        </div>

        {selectedTargets.length > 0 && (
          <div className="selected-targets">
            {selectedTargets.map((target) => (
              <span key={target} className="target-pill">@{target}</span>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}
