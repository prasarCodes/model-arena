import { useState } from 'react'

function IconChevron({ open }) {
  return (
    <svg className={`icon chevron ${open ? 'open' : ''}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M8 10L12 14L16 10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IconPlus() {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 5V19M5 12H19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

function IconClose() {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6 6L18 18M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export function ModelPanel({ models, setModels, panelOpen, setPanelOpen }) {
  const [expanded, setExpanded] = useState({})

  const isExpanded = (index) => expanded[index] ?? true
  const toggleExpanded = (index) => setExpanded((prev) => ({ ...prev, [index]: !(prev[index] ?? true) }))

  const updateModel = (index, patch) => {
    setModels((prev) => prev.map((model, i) => (i === index ? { ...model, ...patch } : model)))
  }

  const addModel = () => {
    setModels((prev) => [
      ...prev,
      {
        id: '',
        display_name: '',
        provider: 'openai',
        model: '',
        api_key: '',
        enabled: true,
      },
    ])
  }

  const removeModel = (index) => {
    setModels((prev) => prev.filter((_, i) => i !== index))
  }

  return (
    <aside className={`panel config-panel ${panelOpen ? 'open' : 'closed'}`}>
      <div className="config-header">
        <h1>Models</h1>
        <button type="button" className="icon-btn ghost" onClick={() => setPanelOpen(false)} aria-label="Hide models panel">
          <IconClose />
        </button>
      </div>
      <p className="hint">Configure models and API keys. Collapse cards to keep things tidy.</p>

      <div className="models-grid">
        {models.map((model, index) => (
          <section className="model-card" key={index}>
            <button type="button" className="model-card-head" onClick={() => toggleExpanded(index)}>
              <div>
                <div className="model-title">{model.display_name || `Model ${index + 1}`}</div>
                <div className="model-subtitle">@{model.id || 'unset'} · {model.provider}</div>
              </div>
              <IconChevron open={isExpanded(index)} />
            </button>

            {isExpanded(index) && (
              <div className="model-card-body">
                <label className="row">Model ID
                  <input value={model.id} onChange={(e) => updateModel(index, { id: e.target.value })} placeholder="chatgpt" />
                </label>
                <label className="row">Model Name
                  <input
                    value={model.display_name}
                    onChange={(e) => updateModel(index, { display_name: e.target.value })}
                    placeholder="ChatGPT"
                  />
                </label>
                <label className="row">Provider
                  <select value={model.provider} onChange={(e) => updateModel(index, { provider: e.target.value })}>
                    <option value="openai">OpenAI</option>
                    <option value="gemini">Gemini</option>
                    <option value="anthropic">Anthropic</option>
                  </select>
                </label>
                <label className="row">Model (optional)
                  <input value={model.model || ''} onChange={(e) => updateModel(index, { model: e.target.value })} placeholder="Leave blank for default" />
                </label>
                <label className="row">API Key
                  <input
                    type="password"
                    value={model.api_key}
                    onChange={(e) => updateModel(index, { api_key: e.target.value })}
                    placeholder="Paste API key"
                  />
                </label>
                <div className="row inline">
                  <label><input type="checkbox" checked={model.enabled !== false} onChange={(e) => updateModel(index, { enabled: e.target.checked })} /> Enabled</label>
                  <button type="button" className="remove" onClick={() => removeModel(index)}>Remove</button>
                </div>
              </div>
            )}
          </section>
        ))}
      </div>
      <button type="button" className="add-model-btn" onClick={addModel}>
        <IconPlus /> Add Model
      </button>
    </aside>
  )
}
