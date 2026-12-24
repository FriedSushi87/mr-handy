#!/usr/bin/env node
/**
 * Local LM Studio MCP Helper Server (zero external dependencies)
 * Bridges Antigravity App <-> LM Studio's OpenAI-compatible local API (default http://localhost:1234/v1)
 * Supports text & vision requests with model caching, bounded file reads, optional dir allowlist, and clean shutdown.
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const BASE_URL = (process.env.LMSTUDIO_BASE_URL || 'http://127.0.0.1:1234/v1').replace(/\/+$/, '');
const DEFAULT_MODEL = process.env.LMSTUDIO_MODEL || 'qwen/qwen4-35b-a3b';
const API_KEY = process.env.LMSTUDIO_API_KEY || 'lm-studio';
const ALLOWED_DIRS = (process.env.LMSTUDIO_ALLOWED_DIRS || '')
  .split(path.delimiter)
  .map((d) => d.trim())
  .filter(Boolean)
  .map((d) => path.resolve(d));

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
const MAX_TEXT_BYTES = 180_000;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

let cachedModels = { at: 0, list: [] };

const TOOLS = [
  {
    name: 'lmstudio_list_models',
    description:
      'List all AI models currently loaded or available in the local LM Studio server. Use this to verify LM Studio is running and check the exact loaded model ID.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'ask_local_qwen',
    description:
      'Send a prompt to the local Qwen4 model running in LM Studio (zero cloud cost, 100% private on this PC). Great for drafting boilerplate, summarizing long text, second-opinion code reviews, or processing private text without using cloud quota.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'The main user instruction or question for the local model.',
        },
        system_prompt: {
          type: 'string',
          description: 'Optional system instruction to guide tone, format, or persona.',
        },
        model: {
          type: 'string',
          description: `Optional model ID override (defaults to ${DEFAULT_MODEL} or the first loaded chat model).`,
        },
        temperature: {
          type: 'number',
          description: 'Sampling temperature between 0.0 and 2.0 (default 0.3).',
        },
        max_tokens: {
          type: 'integer',
          description: 'Maximum tokens to generate (default 2048).',
        },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  },
  {
    name: 'qwen_analyze_file',
    description:
      'Read a local text, code, log, or image file directly on this PC and analyze/summarize it using the local Qwen4 model in LM Studio. Keeps huge files or private images 100% local and saves cloud tokens.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: {
          type: 'string',
          description: 'Absolute path to the local text, code, log, or image file to inspect.',
        },
        instruction: {
          type: 'string',
          description: 'What you want the local Qwen model to extract, summarize, review, or answer about the file.',
        },
        model: {
          type: 'string',
          description: `Optional model ID override (defaults to ${DEFAULT_MODEL}).`,
        },
        max_tokens: {
          type: 'integer',
          description: 'Maximum tokens to generate (default 2048).',
        },
      },
      required: ['file_path', 'instruction'],
      additionalProperties: false,
    },
  },
];

function sendMessage(msg) {
  try {
    process.stdout.write(JSON.stringify(msg) + '\n');
  } catch {
    // ignore broken pipe on shutdown
  }
}

function sendResult(id, result) {
  sendMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  sendMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

process.stdout.on('error', (err) => {
  if (err && err.code === 'EPIPE') process.exit(0);
});

async function fetchModels(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedModels.list.length && now - cachedModels.at < 30_000) {
    return cachedModels.list;
  }
  const res = await fetch(`${BASE_URL}/models`, {
    headers: { Authorization: `Bearer ${API_KEY}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`LM Studio returned HTTP ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  const list = Array.isArray(data?.data) ? data.data : [];
  cachedModels = { at: now, list };
  return list;
}

async function resolveModel(requestedModel) {
  if (requestedModel) return requestedModel;
  try {
    const models = await fetchModels();
    const chatModels = models.filter((m) => !/embed|rerank|bge-|e5-/i.test(String(m?.id || '')));
    const pool = chatModels.length ? chatModels : models;
    if (pool.length === 0) return DEFAULT_MODEL;
    const exact = pool.find((m) => m.id === DEFAULT_MODEL);
    if (exact) return exact.id;
    const qwenMatch = pool.find((m) => /qwen[-_]?4/i.test(String(m.id)));
    if (qwenMatch) return qwenMatch.id;
    return pool[0].id;
  } catch {
    return DEFAULT_MODEL;
  }
}

async function callChatCompletion({ messages, model, temperature = 0.3, max_tokens = 2048 }) {
  const resolvedModel = await resolveModel(model);
  const safeTemp = Number.isFinite(temperature) ? Math.max(0, Math.min(2, temperature)) : 0.3;
  const safeMax = Number.isFinite(max_tokens) ? Math.max(16, Math.min(16384, Math.round(max_tokens))) : 2048;

  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({
      model: resolvedModel,
      messages,
      temperature: safeTemp,
      max_tokens: safeMax,
      stream: false,
    }),
    signal: AbortSignal.timeout(180000),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`LM Studio chat error (HTTP ${res.status}): ${body}`);
  }

  const data = await res.json();
  const msgObj = data?.choices?.[0]?.message || {};
  const raw = msgObj.content || msgObj.reasoning_content || msgObj.reasoning || '';
  const choice = String(raw).replace(/<think>[\s\S]*?<\/think>/gi, '').trim() || String(raw).trim();
  const usage = data?.usage || {};
  return {
    model: data?.model || resolvedModel,
    content: choice,
    usage,
  };
}

function readBoundedUtf8(filePath, maxBytes) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const toRead = Math.min(stat.size, maxBytes);
    const buf = Buffer.alloc(toRead);
    const bytesRead = fs.readSync(fd, buf, 0, toRead, 0);
    return {
      text: buf.subarray(0, bytesRead).toString('utf8'),
      truncated: stat.size > maxBytes,
      totalBytes: stat.size,
    };
  } finally {
    fs.closeSync(fd);
  }
}

async function handleToolCall(name, args = {}) {
  try {
    if (name === 'lmstudio_list_models') {
      const models = await fetchModels(true);
      if (models.length === 0) {
        return {
          content: [
            {
              type: 'text',
              text: `LM Studio responded at ${BASE_URL}, but no models are currently loaded. Load "${DEFAULT_MODEL}" in LM Studio and ensure the Local Server is running.`,
            },
          ],
        };
      }
      const list = models.map((m) => `- ${m.id}`).join('\n');
      return {
        content: [
          {
            type: 'text',
            text: `Connected to LM Studio at ${BASE_URL}.\nAvailable models:\n${list}`,
          },
        ],
      };
    }

    if (name === 'ask_local_qwen') {
      const promptText = String(args.prompt || '').trim();
      if (!promptText) {
        return { isError: true, content: [{ type: 'text', text: 'Prompt cannot be empty.' }] };
      }
      const messages = [];
      if (args.system_prompt) {
        messages.push({ role: 'system', content: String(args.system_prompt) });
      }
      messages.push({ role: 'user', content: promptText });

      const result = await callChatCompletion({
        messages,
        model: args.model,
        temperature: typeof args.temperature === 'number' ? args.temperature : 0.3,
        max_tokens: typeof args.max_tokens === 'number' ? args.max_tokens : 2048,
      });

      const stats = result.usage?.total_tokens
        ? `\n\n---\n_Local model: \`${result.model}\` | Tokens: ${result.usage.prompt_tokens ?? '?'} in / ${result.usage.completion_tokens ?? '?'} out (local, $0)_`
        : `\n\n---\n_Local model: \`${result.model}\` (local, $0)_`;

      return {
        content: [{ type: 'text', text: `${result.content}${stats}` }],
      };
    }

    if (name === 'qwen_analyze_file') {
      const rawPath = String(args.file_path || '').trim();
      if (!rawPath || rawPath.startsWith('\\\\.\\') || WINDOWS_RESERVED_RE.test(path.basename(rawPath))) {
        return { isError: true, content: [{ type: 'text', text: 'Invalid or disallowed file path.' }] };
      }
      const filePath = path.resolve(rawPath);
      if (ALLOWED_DIRS.length > 0) {
        const inside = ALLOWED_DIRS.some((root) => {
          const prefix = root.endsWith(path.sep) ? root : root + path.sep;
          return filePath.toLowerCase().startsWith(prefix.toLowerCase());
        });
        if (!inside) {
          return {
            isError: true,
            content: [{ type: 'text', text: `Access denied: file is outside LMSTUDIO_ALLOWED_DIRS.` }],
          };
        }
      }
      if (!fs.existsSync(filePath)) {
        return { isError: true, content: [{ type: 'text', text: `File not found: ${filePath}` }] };
      }
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) {
        return { isError: true, content: [{ type: 'text', text: `Path is not a regular file: ${filePath}` }] };
      }

      const ext = path.extname(filePath).toLowerCase();
      const instruction = String(args.instruction || 'Describe and analyze this file.').trim();
      let messages;

      if (IMAGE_EXTENSIONS.has(ext)) {
        if (stat.size > MAX_IMAGE_BYTES) {
          return {
            isError: true,
            content: [{ type: 'text', text: `Image exceeds ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)}MB limit.` }],
          };
        }
        const bytes = fs.readFileSync(filePath);
        const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : `image/${ext.slice(1)}`;
        const dataUrl = `data:${mime};base64,${bytes.toString('base64')}`;
        messages = [
          {
            role: 'user',
            content: [
              { type: 'text', text: instruction },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ];
      } else {
        const readRes = readBoundedUtf8(filePath, MAX_TEXT_BYTES);
        const content = readRes.truncated
          ? `${readRes.text}\n\n[Truncated: showing first ${MAX_TEXT_BYTES} of ${readRes.totalBytes} bytes]`
          : readRes.text;
        messages = [
          {
            role: 'system',
            content: 'You are a precise local technical analyst. Answer concisely and accurately based on the provided file.',
          },
          {
            role: 'user',
            content: `File: ${filePath}\n\nInstruction: ${instruction}\n\n--- FILE CONTENT ---\n${content}`,
          },
        ];
      }

      const result = await callChatCompletion({
        messages,
        model: args.model,
        temperature: 0.2,
        max_tokens: typeof args.max_tokens === 'number' ? args.max_tokens : 2048,
      });

      return {
        content: [
          {
            type: 'text',
            text: `${result.content}\n\n---\n_Analyzed locally by \`${result.model}\` ($0 cloud tokens)_`,
          },
        ],
      };
    }

    return {
      isError: true,
      content: [{ type: 'text', text: `Unknown tool: ${name}` }],
    };
  } catch (err) {
    const hint =
      err?.cause?.code === 'ECONNREFUSED' || String(err?.message).includes('fetch failed')
        ? `Could not connect to LM Studio at ${BASE_URL}. Please open LM Studio, load "${DEFAULT_MODEL}", and click "Start Server" in the Developer tab (port 1234).`
        : String(err?.message || err);
    return {
      isError: true,
      content: [{ type: 'text', text: hint }],
    };
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('close', () => process.exit(0));

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    sendError(null, -32700, 'Parse error');
    return;
  }

  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    sendError(null, -32600, 'Invalid Request');
    return;
  }

  const { id, method, params } = msg;

  if (id === undefined || id === null) {
    return;
  }

  try {
    if (method === 'initialize') {
      sendResult(id, {
        protocolVersion: params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: {
          name: 'lmstudio-qwen-helper',
          version: '1.1.0',
        },
      });
    } else if (method === 'ping') {
      sendResult(id, {});
    } else if (method === 'tools/list') {
      sendResult(id, { tools: TOOLS });
    } else if (method === 'tools/call') {
      const result = await handleToolCall(params?.name, params?.arguments);
      sendResult(id, result);
    } else {
      sendError(id, -32601, `Method not found: ${method}`);
    }
  } catch (err) {
    sendError(id, -32603, String(err?.message || err));
  }
});
