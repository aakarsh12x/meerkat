/**
 * Pluggable Embedding Providers for generating vector embeddings for keywords and profile terms.
 */

export interface EmbeddingProvider {
  readonly modelName: string;
  readonly dimension: number;
  embedText(text: string): Promise<Float32Array>;
  embedBatch(texts: string[]): Promise<Float32Array[]>;
}

/**
 * Deterministic semantic mock provider.
 * Generates unit-normalized embeddings with deterministic semantic overlap
 * for reproducible tests and local development.
 */
export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly modelName: string = "mock-semantic-1024";
  readonly dimension: number;

  constructor(dimension = 1024) {
    this.dimension = dimension;
  }

  private hashString(str: string): number {
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) + hash) + str.charCodeAt(i);
      hash |= 0;
    }
    return hash;
  }

  private pseudoRandom(seed: number): () => number {
    let s = seed;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
  }

  async embedText(text: string): Promise<Float32Array> {
    const clean = text.trim().toLowerCase();
    const vec = new Float32Array(this.dimension);

    // Split compound terms and sum their deterministic hashed representations
    const tokens = clean.split(/[\s-_]+/);
    for (const token of tokens) {
      const rng = this.pseudoRandom(this.hashString(token));
      for (let i = 0; i < this.dimension; i++) {
        const u1 = Math.max(1e-7, rng());
        const u2 = rng();
        const normal = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        vec[i] += normal;
      }
    }

    // Unit normalize
    let norm = 0;
    for (let i = 0; i < this.dimension; i++) norm += vec[i] * vec[i];
    norm = Math.sqrt(norm);
    if (norm > 0) {
      for (let i = 0; i < this.dimension; i++) vec[i] /= norm;
    }
    return vec;
  }

  async embedBatch(texts: string[]): Promise<Float32Array[]> {
    return Promise.all(texts.map((t) => this.embedText(t)));
  }
}

/**
 * OpenAI text-embedding-3 provider.
 */
export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  readonly modelName: string;
  readonly dimension: number;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(options: { apiKey?: string; model?: string; dimension?: number; baseUrl?: string } = {}) {
    this.apiKey = options.apiKey ?? process.env.OPENAI_API_KEY ?? "";
    this.modelName = options.model ?? "text-embedding-3-large";
    this.dimension = options.dimension ?? 1024;
    this.baseUrl = options.baseUrl ?? "https://api.openai.com/v1";
  }

  async embedText(text: string): Promise<Float32Array> {
    const [vec] = await this.embedBatch([text]);
    return vec;
  }

  async embedBatch(texts: string[]): Promise<Float32Array[]> {
    if (!this.apiKey) {
      throw new Error("OpenAI API key is missing. Set OPENAI_API_KEY or pass apiKey.");
    }
    const response = await fetch(`${this.baseUrl}/embeddings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        input: texts,
        model: this.modelName,
        dimensions: this.dimension,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`OpenAI Embedding API error (${response.status}): ${errText}`);
    }

    const data = (await response.json()) as {
      data: Array<{ embedding: number[]; index: number }>;
    };

    return data.data
      .sort((a, b) => a.index - b.index)
      .map((item) => Float32Array.from(item.embedding));
  }
}

/**
 * Gemini Embeddings API provider.
 */
export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly modelName: string;
  readonly dimension: number;
  private readonly apiKey: string;

  constructor(options: { apiKey?: string; model?: string; dimension?: number } = {}) {
    this.apiKey = options.apiKey ?? process.env.GEMINI_API_KEY ?? "";
    this.modelName = options.model ?? "text-embedding-004";
    this.dimension = options.dimension ?? 768; // Gemini standard dimension
  }

  async embedText(text: string): Promise<Float32Array> {
    const [vec] = await this.embedBatch([text]);
    return vec;
  }

  async embedBatch(texts: string[]): Promise<Float32Array[]> {
    if (!this.apiKey) {
      throw new Error("Gemini API key is missing. Set GEMINI_API_KEY or pass apiKey.");
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.modelName}:batchEmbedContents?key=${this.apiKey}`;
    const requests = texts.map((t) => ({
      model: `models/${this.modelName}`,
      content: { parts: [{ text: t }] },
      outputDimensionality: this.dimension,
    }));

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requests }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Gemini Embedding API error (${response.status}): ${errText}`);
    }

    const data = (await response.json()) as {
      embeddings: Array<{ values: number[] }>;
    };

    return data.embeddings.map((item) => Float32Array.from(item.values));
  }
}

/**
 * 100% Free, local open-source embedding provider via Ollama.
 * Compatible with local models such as 'all-minilm', 'nomic-embed-text', 'bge-m3', or 'mxbai-embed-large'.
 * Requires no API keys, runs locally with zero external network dependencies.
 */
export class LocalOllamaEmbeddingProvider implements EmbeddingProvider {
  readonly modelName: string;
  readonly dimension: number;
  private readonly endpoint: string;

  constructor(options: { model?: string; dimension?: number; endpoint?: string } = {}) {
    this.modelName = options.model ?? "nomic-embed-text";
    this.dimension = options.dimension ?? 768;
    this.endpoint = options.endpoint ?? process.env.OLLAMA_HOST ?? "http://localhost:11434";
  }

  async embedText(text: string): Promise<Float32Array> {
    const response = await fetch(`${this.endpoint}/api/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.modelName,
        prompt: text,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ollama Local Embedding API error (${response.status}): ${errText}`);
    }

    const data = (await response.json()) as { embedding: number[] };
    return Float32Array.from(data.embedding);
  }

  async embedBatch(texts: string[]): Promise<Float32Array[]> {
    return Promise.all(texts.map((t) => this.embedText(t)));
  }
}

