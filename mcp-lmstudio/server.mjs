#!/usr/bin/env node
/**
 * Local LM Studio MCP Helper Server (zero external dependencies)
 * Bridges Antigravity App <-> LM Studio's OpenAI-compatible local API (default http://localhost:1234/v1)
 * Supports text & vision requests to qwen/qwen4-35b-a3b (or any model loaded in LM Studio).
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const BASE_URL = (process.env.LMSTUDIO_BASE_URL || 'http://127.0.0.1:1234/v1').replace(/\/+$/, '');
const DEFAULT_MODEL = process.env.LMSTUDIO_MODEL || 'qwen/qwen4-35b-a3b';
const API_KEY = process.env.LMSTUDIO_API_KEY || 'lm-studio';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);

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
          description: `Optional model ID override (defaults to ${DEFAULT_MODEL} or the first loaded model).`,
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
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendResult(id, result) {
  sendMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  sendMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

async function fetchModels() {
  const res = await fetch(`${BASE_URL}/models`, {
    headers: { Authorization: `Bearer ${API_KEY}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`LM Studio returned HTTP ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  return Array.isArray(data?.data) ? data.data : [];
}

async function resolveModel(requestedModel) {
  if (requestedModel) return requestedModel;
  try {
    const models = await fetchModels();
    if (models.length === 0) return DEFAULT_MODEL;
    const exact = models.find((m) => m.id === DEFAULT_MODEL);
    if (exact) return exact.id;
    const qwenMatch = models.find((m) => String(m.id).toLowerCase().includes('qwen4'));
    if (qwenMatch) return qwenMatch.id;
    return models[0].id;
  } catch {
    return DEFAULT_MODEL;
  }
}

async function callChatCompletion({ messages, model, temperature = 0.3, max_tokens = 2048 }) {
  const resolvedModel = await resolveModel(model);
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({
      model: resolvedModel,
      messages,
      temperature,
      max_tokens,
      stream: false,
    }),
    signal: AbortSignal.timeout(180000),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`LM Studio chat error (HTTP ${res.status}): ${body}`);
  }

  const data = await res.json();
  const choice = data?.choices?.[0]?.message?.content || '';
  const usage = data?.usage || {};
  return {
    model: data?.model || resolvedModel,
    content: choice,
    usage,
  };
}

async function handleToolCall(name, args = {}) {
  try {
    if (name === 'lmstudio_list_models') {
      const models = await fetchModels();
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
      const messages = [];
      if (args.system_prompt) {
        messages.push({ role: 'system', content: String(args.system_prompt) });
      }
      messages.push({ role: 'user', content: String(args.prompt || '') });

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
      const filePath = path.resolve(String(args.file_path || ''));
      if (!fs.existsSync(filePath)) {
        return {
          isError: true,
          content: [{ type: 'text', text: `File not found: ${filePath}` }],
        };
      }

      const ext = path.extname(filePath).toLowerCase();
      let messages;

      if (IMAGE_EXTENSIONS.has(ext)) {
        const bytes = fs.readFileSync(filePath);
        const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : `image/${ext.slice(1)}`;
        const dataUrl = `data:${mime};base64,${bytes.toString('base64')}`;
        messages = [
          {
            role: 'user',
            content: [
              { type: 'text', text: String(args.instruction || 'Describe and analyze this image.') },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ];
      } else {
        const stat = fs.statSync(filePath);
        const maxChars = 400_000; // Safe large slice for local Qwen4 context
        const raw = fs.readFileSync(filePath, 'utf8');
        const content = raw.length > maxChars
          ? `${raw.slice(0, maxChars)}\n\n[Truncated: showing first ${maxChars} of ${raw.length} characters (${stat.size} bytes)]`
          : raw;
        messages = [
          {
            role: 'system',
            content: 'You are a precise local technical analyst. Answer concisely and accurately based on the provided file.',
          },
          {
            role: 'user',
            content: `File: ${filePath}\n\nInstruction: ${args.instruction}\n\n--- FILE CONTENT ---\n${content}`,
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

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }

  const { id, method, params } = msg;

  // Notifications have no id and require no response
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
          version: '1.0.0',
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
