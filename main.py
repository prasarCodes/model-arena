import re
import logging
import asyncio
from pathlib import Path
from typing import Any, Literal, Optional

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

MENTION_RE = re.compile(r"@([a-zA-Z0-9_-]+)")
logger = logging.getLogger("multi_agent_chat")
logging.basicConfig(level=logging.INFO)


class AgentConfig(BaseModel):
    id: str = Field(min_length=1)
    display_name: str = Field(min_length=1)
    provider: Literal["openai", "gemini", "anthropic"]
    api_key: str = Field(min_length=1)
    model: Optional[str] = None
    enabled: bool = True


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str
    sender: str


class ChatRequest(BaseModel):
    message: str = Field(min_length=1)
    agents: list[AgentConfig]
    conversation: list[ChatMessage] = Field(default_factory=list)
    source_sender: str = "user"
    target_ids: Optional[list[str]] = None
    allow_agent_mentions: bool = False
    max_chain_turns: Optional[int] = Field(default=None, ge=1, le=50)


class ChatResponse(BaseModel):
    responses: list[ChatMessage]


app = FastAPI(title="Multi-Agent Chat")
BASE_DIR = Path(__file__).resolve().parent

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=str(BASE_DIR / "static")), name="static")


def extract_mentions(text: str) -> set[str]:
    return {m.lower() for m in MENTION_RE.findall(text)}


def normalize_agent_id(value: str) -> str:
    return value.strip().lower()


def choose_initial_targets(message: str, active_agent_ids: set[str]) -> list[str]:
    mentions = extract_mentions(message)
    mentioned_targets = [agent_id for agent_id in active_agent_ids if agent_id in mentions]
    if mentioned_targets:
        return sorted(mentioned_targets)
    return sorted(active_agent_ids)


def enforce_target_prefix(reply_text: str, target_id: str) -> str:
    # Normalize "@target:", "@target -", etc. to "@target ..."
    prefix_pattern = re.compile(rf"^\s*@{re.escape(target_id)}\s*[:\-.,]?\s*", re.IGNORECASE)
    cleaned = prefix_pattern.sub("", reply_text, count=1).lstrip()
    return f"@{target_id} {cleaned}" if cleaned else f"@{target_id}"


def build_context(
    agent_id: str,
    conversation: list[ChatMessage],
    user_message: str,
    source_sender: str,
    active_agent_ids: set[str],
) -> str:
    recent_conversation = conversation[-20:]
    normalized_source = source_sender.strip().lower()
    is_agent_to_agent = normalized_source in active_agent_ids and normalized_source != agent_id
    lines = [
        "You are participating in a multi-agent group chat.",
        f"Your identity is @{agent_id}. Never roleplay as another agent.",
        "If you want another agent to answer next, mention them as @agent_id.",
        "Always answer the most recent [user] message directly.",
        "Do not say you already asked a question in a previous turn.",
        "Do not ask for confirmation to proceed unless the user explicitly asks for options.",
        "Be concise and helpful.",
    ]
    if is_agent_to_agent:
        lines.append(
            f"This incoming turn is from @{normalized_source}. Start your reply with @{normalized_source}."
        )
    lines.extend(["", "Conversation so far:"])

    for msg in recent_conversation:
        if msg.sender.strip().lower() == "system":
            continue
        lines.append(f"[{msg.role}] {msg.sender}: {msg.content}")

    incoming_role = "assistant" if is_agent_to_agent else "user"
    incoming_sender = normalized_source if is_agent_to_agent else "user"
    if (
        not recent_conversation
        or recent_conversation[-1].role != incoming_role
        or recent_conversation[-1].sender != incoming_sender
        or recent_conversation[-1].content != user_message
    ):
        lines.append(f"[{incoming_role}] {incoming_sender}: {user_message}")
    return "\n".join(lines)


async def ask_openai(api_key: str, model: str, prompt: str) -> str:
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": "You are in a multi-agent chat."},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.7,
    }
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post("https://api.openai.com/v1/chat/completions", headers=headers, json=payload)

    if resp.status_code >= 400:
        raise HTTPException(status_code=400, detail=f"OpenAI error: {resp.text}")

    data = resp.json()
    return data["choices"][0]["message"]["content"].strip()


async def ask_gemini(api_key: str, model: str, prompt: str) -> str:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.7},
    }
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post(url, json=payload)

    if resp.status_code >= 400:
        raise HTTPException(status_code=400, detail=f"Gemini error: {resp.text}")

    data = resp.json()
    candidates = data.get("candidates", [])
    if not candidates:
        raise HTTPException(status_code=400, detail="Gemini returned no candidates")

    parts = candidates[0].get("content", {}).get("parts", [])
    text_parts = [p.get("text", "") for p in parts if p.get("text")]
    return "\n".join(text_parts).strip()


async def ask_anthropic(api_key: str, model: str, prompt: str) -> str:
    headers = {
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    payload = {
        "model": model,
        "max_tokens": 800,
        "temperature": 0.7,
        "messages": [{"role": "user", "content": prompt}],
    }
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post("https://api.anthropic.com/v1/messages", headers=headers, json=payload)

    if resp.status_code >= 400:
        raise HTTPException(status_code=400, detail=f"Anthropic error: {resp.text}")

    data = resp.json()
    content = data.get("content", [])
    text_parts = [item.get("text", "") for item in content if item.get("type") == "text"]
    return "\n".join(text_parts).strip()


async def ask_provider(agent: AgentConfig, prompt: str) -> str:
    provider_model_defaults = {
        "openai": "gpt-4o-mini",
        "gemini": "gemini-2.5-flash",
        "anthropic": "claude-3-5-sonnet-20241022",
    }
    model = agent.model or provider_model_defaults[agent.provider]

    if agent.provider == "openai":
        return await ask_openai(agent.api_key, model, prompt)
    if agent.provider == "gemini":
        return await ask_gemini(agent.api_key, model, prompt)
    if agent.provider == "anthropic":
        return await ask_anthropic(agent.api_key, model, prompt)

    raise HTTPException(status_code=400, detail=f"Unsupported provider: {agent.provider}")


@app.get("/")
async def serve_index() -> FileResponse:
    return FileResponse(str(BASE_DIR / "static" / "index.html"))


@app.post("/api/chat", response_model=ChatResponse)
async def chat(req: ChatRequest, request: Request) -> ChatResponse:
    logger.info("User message: %s", req.message)
    active_agents = [a for a in req.agents if a.enabled]
    if not active_agents:
        raise HTTPException(status_code=400, detail="At least one enabled agent is required")

    normalized_source = req.source_sender.strip().lower()
    by_id = {normalize_agent_id(agent.id): agent for agent in active_agents}
    active_ids = set(by_id.keys())
    if req.target_ids:
        requested_targets = [normalize_agent_id(value) for value in req.target_ids]
        initial_targets = sorted({target for target in requested_targets if target in active_ids})
    else:
        initial_targets = choose_initial_targets(req.message, active_ids)

    if not initial_targets:
        raise HTTPException(status_code=400, detail="No matching agents for mentioned tags")

    conversation = list(req.conversation)
    queue = list(initial_targets)
    enqueue_seen: set[tuple[str, int]] = {(agent_id, 0) for agent_id in queue}
    response_counts = {agent_id: 0 for agent_id in active_ids}

    responses: list[ChatMessage] = []
    max_chain_turns = req.max_chain_turns if req.max_chain_turns is not None else 50
    max_turns_per_agent = 3
    turn = 0

    while queue and turn < max_chain_turns:
        if await request.is_disconnected():
            break

        agent_id = queue.pop(0)
        agent = by_id.get(agent_id)
        if not agent:
            turn += 1
            continue

        if response_counts[agent_id] >= max_turns_per_agent:
            logger.info("Skipping [%s]: reached per-agent turn limit (%s)", agent_id, max_turns_per_agent)
            turn += 1
            continue

        # Intentional pacing only for model-to-model relay hops.
        if normalized_source != "user":
            logger.info("Pausing 5s before calling [%s] (relay hop)", agent_id)
            await asyncio.sleep(5)
        if await request.is_disconnected():
            break

        prompt = build_context(
            agent_id=agent_id,
            conversation=conversation,
            user_message=req.message,
            source_sender=req.source_sender,
            active_agent_ids=active_ids,
        )
        reply_text = await ask_provider(agent, prompt)
        if normalized_source in active_ids and normalized_source != agent_id:
            reply_text = enforce_target_prefix(reply_text, normalized_source)

        if await request.is_disconnected():
            break

        assistant_message = ChatMessage(role="assistant", content=reply_text, sender=agent_id)
        logger.info("Agent response [%s]: %s", agent_id, reply_text)
        responses.append(assistant_message)
        conversation.append(assistant_message)
        response_counts[agent_id] += 1

        if req.allow_agent_mentions:
            mentioned = {m for m in extract_mentions(reply_text) if m != agent_id}
            for target in sorted(mentioned):
                if target in active_ids and target != agent_id:
                    key = (target, response_counts[target])
                    if key not in enqueue_seen:
                        queue.append(target)
                        enqueue_seen.add(key)

        turn += 1

    return ChatResponse(responses=responses)


@app.get("/health")
async def health() -> dict[str, Any]:
    return {"ok": True}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
