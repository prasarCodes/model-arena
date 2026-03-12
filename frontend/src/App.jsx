import { useEffect, useMemo, useRef, useState } from 'react'
import { ModelPanel } from './components/ModelPanel'
import { ChatWindow } from './components/ChatWindow'
import { useLocalStorage } from './hooks/useLocalStorage'

const HARD_MAX_RELAY_HOPS = 30
const AGENTS_KEY = 'multi-agent-chat.agents.v2'
const SETTINGS_KEY = 'multi-agent-chat.settings.v2'

const defaultModels = [
  { id: 'chatgpt', display_name: 'ChatGPT', provider: 'openai', model: '', api_key: '', enabled: true },
  { id: 'gemini', display_name: 'Gemini', provider: 'gemini', model: '', api_key: '', enabled: true },
]

const defaultSettings = { allowRelays: false, useMaxLimit: true, maxChainTurns: 3 }

export default function App() {
  const [panelOpen, setPanelOpen] = useState(true)
  const [models, setModels] = useLocalStorage(AGENTS_KEY, defaultModels)
  const [settings, setSettings] = useLocalStorage(SETTINGS_KEY, defaultSettings)
  const [messages, setMessages] = useState([])
  const [prompt, setPrompt] = useState('')
  const [mention, setMention] = useState({ open: false, start: -1, options: [], active: 0 })
  const [typingTargets, setTypingTargets] = useState([])
  const [sending, setSending] = useState(false)

  const promptRef = useRef(null)
  const controllerRef = useRef(null)
  const relayTimerRef = useRef(null)
  const relayQueueRef = useRef([])
  const relayHopRef = useRef(0)
  const chainActiveRef = useRef(false)
  const messagesRef = useRef(null)

  useEffect(() => {
    if (messagesRef.current) {
      messagesRef.current.scrollTop = messagesRef.current.scrollHeight
    }
  }, [messages, typingTargets])

  useEffect(() => {
    messagesRef.current = document.getElementById('messages')
  }, [])

  const availableIds = useMemo(
    () => [...new Set(models.map((a) => (a.id || '').trim().toLowerCase()).filter(Boolean))].sort(),
    [models],
  )

  const selectedTargets = useMemo(() => {
    const mentions = [...prompt.matchAll(/@([a-zA-Z0-9_-]+)/g)].map((m) => m[1].toLowerCase())
    return [...new Set(mentions.filter((id) => availableIds.includes(id)))]
  }, [prompt, availableIds])

  const appendMessage = (msg) => setMessages((prev) => [...prev, msg])

  const stopChain = (notify = false) => {
    chainActiveRef.current = false
    relayQueueRef.current = []
    relayHopRef.current = 0
    if (relayTimerRef.current) {
      clearTimeout(relayTimerRef.current)
      relayTimerRef.current = null
    }
    if (controllerRef.current) {
      controllerRef.current.abort()
      controllerRef.current = null
    }
    setTypingTargets([])
    setSending(false)
    if (notify) {
      appendMessage({ role: 'assistant', sender: 'system', content: 'Stopped current run.' })
    }
  }

  const clearChat = () => {
    stopChain(false)
    setMessages([])
    setPrompt('')
    setMention({ open: false, start: -1, options: [], active: 0 })
  }

  const collectModels = () =>
    models
      .map((model) => ({ ...model, id: (model.id || '').trim(), display_name: (model.display_name || '').trim(), api_key: (model.api_key || '').trim(), model: (model.model || '').trim() || null }))
      .filter((model) => model.id && model.display_name && model.api_key)

  const conversationForApi = () => messages.filter((msg) => msg.sender !== 'system')

  const getTargetModelIds = (message, modelsSnapshot) => {
    const enabledIds = modelsSnapshot.filter((a) => a.enabled !== false).map((a) => a.id.toLowerCase())
    const mentions = new Set([...message.matchAll(/@([a-zA-Z0-9_-]+)/g)].map((m) => m[1].toLowerCase()))
    const targets = enabledIds.filter((id) => mentions.has(id))
    return targets.length ? targets : enabledIds
  }

  const getRelayLimit = () => {
    const configured = settings.useMaxLimit ? Number(settings.maxChainTurns) || 3 : HARD_MAX_RELAY_HOPS
    return Math.min(HARD_MAX_RELAY_HOPS, Math.max(1, configured))
  }

  const enqueueRelayMessages = (responses, modelsSnapshot) => {
    const available = new Set(modelsSnapshot.map((a) => a.id.toLowerCase()))
    for (const msg of responses) {
      if (!msg || msg.role !== 'assistant' || !msg.content) continue
      const sender = (msg.sender || '').toLowerCase()
      const mentions = [...msg.content.matchAll(/@([a-zA-Z0-9_-]+)/g)]
        .map((m) => m[1].toLowerCase())
        .filter((id) => available.has(id) && id !== sender)
      if (mentions.length) {
        relayQueueRef.current.push({ content: msg.content, sender, targets: mentions })
      }
    }
  }

  const sendTurn = async ({ message, modelsSnapshot, sourceSender = 'user', appendAsUser = false, targetHint = [] }) => {
    if (!chainActiveRef.current) return

    if (appendAsUser) {
      appendMessage({ role: 'user', sender: 'user', content: message })
      setPrompt('')
      setMention({ open: false, start: -1, options: [], active: 0 })
    }

    setTypingTargets(targetHint.length ? targetHint : getTargetModelIds(message, modelsSnapshot))
    controllerRef.current = new AbortController()

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controllerRef.current.signal,
        body: JSON.stringify({
          message,
          agents: modelsSnapshot,
          conversation: conversationForApi(),
          source_sender: sourceSender,
          target_ids: targetHint.length ? targetHint : undefined,
          allow_agent_mentions: false,
          max_chain_turns: 1,
        }),
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.detail || 'Failed to send message')
      }

      setTypingTargets([])
      const responses = data.responses || []
      responses.forEach((msg) => appendMessage(msg))

      if (!settings.allowRelays) {
        stopChain(false)
        return
      }

      enqueueRelayMessages(responses, modelsSnapshot)
      if (!relayQueueRef.current.length) {
        stopChain(false)
        return
      }

      if (relayHopRef.current >= getRelayLimit()) {
        appendMessage({ role: 'assistant', sender: 'system', content: 'Stopped relay: reached max relay limit.' })
        stopChain(false)
        return
      }

      const nextRelay = relayQueueRef.current.shift()
      relayHopRef.current += 1
      relayTimerRef.current = setTimeout(() => {
        relayTimerRef.current = null
        void sendTurn({
          message: nextRelay.content,
          modelsSnapshot,
          sourceSender: nextRelay.sender,
          appendAsUser: false,
          targetHint: nextRelay.targets,
        })
      }, 5000)
    } catch (error) {
      if (error.name !== 'AbortError') {
        appendMessage({ role: 'assistant', sender: 'system', content: `Error: ${error.message}` })
      }
      stopChain(false)
    } finally {
      controllerRef.current = null
      if (chainActiveRef.current) setSending(true)
    }
  }

  const handleSubmit = async () => {
    if (sending) return
    const message = prompt.trim()
    if (!message) return

    const modelsSnapshot = collectModels()
    if (!modelsSnapshot.length) {
      appendMessage({ role: 'assistant', sender: 'system', content: 'Add at least one model with ID, name, and API key.' })
      return
    }

    chainActiveRef.current = true
    relayQueueRef.current = []
    relayHopRef.current = 0
    setSending(true)
    await sendTurn({ message, modelsSnapshot, sourceSender: 'user', appendAsUser: true })
  }

  const insertMention = (id) => {
    if (!mention.open || mention.start < 0 || !promptRef.current) return
    const cursor = promptRef.current.selectionStart
    const before = prompt.slice(0, mention.start)
    const after = prompt.slice(cursor)
    const replacement = `@${id} `
    const next = `${before}${replacement}${after}`
    setPrompt(next)
    setMention({ open: false, start: -1, options: [], active: 0 })
    requestAnimationFrame(() => {
      const pos = before.length + replacement.length
      promptRef.current.focus()
      promptRef.current.setSelectionRange(pos, pos)
    })
  }

  return (
    <div className={`app-shell ${panelOpen ? 'panel-open' : 'panel-closed'}`}>
      <ModelPanel models={models} setModels={setModels} panelOpen={panelOpen} setPanelOpen={setPanelOpen} />
      <ChatWindow
        messages={messages}
        typingTargets={typingTargets}
        selectedTargets={selectedTargets}
        prompt={prompt}
        setPrompt={setPrompt}
        onSubmit={handleSubmit}
        onStop={() => stopChain(true)}
        sending={sending}
        settings={settings}
        setSettings={setSettings}
        mention={mention}
        setMention={setMention}
        onInsertMention={insertMention}
        promptRef={promptRef}
        availableIds={availableIds}
        panelOpen={panelOpen}
        setPanelOpen={setPanelOpen}
        onClearChat={clearChat}
      />
    </div>
  )
}
