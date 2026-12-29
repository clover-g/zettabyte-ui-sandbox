export type SimGL = WebGLRenderingContext;

export type SimFormat = {
  kind: "float32" | "float16" | "rgba8";
  type: number;
  internalFormat: number;
  linear: boolean;
  encode: number;
  label: string;
};

export type SimDebugInfo = {
  webgl2: boolean;
  format: string;
  linear: boolean;
  manualFilter: boolean;
  encode: number;
  precision: string;
  highp: boolean;
  extensions: string;
  canvas: string;
  sim: string;
  dpr: string;
};

const RGBA16F = 0x881a;
const RGBA32F = 0x8814;

export function createSimContext(
  canvas: HTMLCanvasElement,
  attrs: WebGLContextAttributes,
): { gl: SimGL; webgl2: boolean } | null {
  const attempts: WebGLContextAttributes[] = [
    { ...attrs, failIfMajorPerformanceCaveat: false },
    {
      alpha: attrs.alpha ?? true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      failIfMajorPerformanceCaveat: false,
    },
    { failIfMajorPerformanceCaveat: false },
  ];
  for (const attempt of attempts) {
    const gl2 = canvas.getContext("webgl2", attempt);
    if (gl2) return { gl: gl2 as unknown as SimGL, webgl2: true };
    const gl1 = canvas.getContext("webgl", attempt) ?? canvas.getContext("experimental-webgl", attempt);
    if (gl1) return { gl: gl1 as SimGL, webgl2: false };
  }
  return null;
}

export function viewportSize(): { w: number; h: number } {
  const view = window.visualViewport;
  const w = Math.round(view?.width || window.innerWidth || document.documentElement.clientWidth || 0);
  const h = Math.round(view?.height || window.innerHeight || document.documentElement.clientHeight || 0);
  return { w: Math.max(1, w), h: Math.max(1, h) };
}

export function isWebGL2(gl: SimGL): boolean {
  return typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
}

export function prepareShader(
  gl: SimGL,
  source: string,
  kind: "vert" | "frag",
  precision: "highp" | "mediump" = "highp",
): string {
  let body = source.trim();
  if (!body.includes("precision highp float") && !body.includes("precision mediump float")) {
    body = `precision highp float;\nprecision highp int;\n${body}`;
  } else if (!body.includes("precision highp int") && !body.includes("precision mediump int")) {
    body = body.replace(/precision (highp|mediump) float;/, "precision $1 float;\nprecision highp int;");
  }
  if (
    kind === "frag" &&
    body.includes("sampler2D") &&
    !/precision\s+(lowp|mediump|highp)\s+sampler2D/.test(body)
  ) {
    if (body.includes("precision highp int;")) {
      body = body.replace("precision highp int;", "precision highp int;\nprecision highp sampler2D;");
    } else {
      body = `precision highp sampler2D;\n${body}`;
    }
  }
  if (precision === "mediump") {
    body = body.replace(/\bhighp\b/g, "mediump");
  }
  if (!isWebGL2(gl)) return body;
  if (kind === "vert") {
    body = body.replace(/\battribute\b/g, "in").replace(/\bvarying\b/g, "out");
  } else {
    body = body
      .replace(/\bvarying\b/g, "in")
      .replace(/\btexture2D\b/g, "texture")
      .replace(/\bgl_FragColor\b/g, "fragColor");
    const marker = precision === "mediump"
      ? "precision mediump float;\nprecision mediump int;\nprecision mediump sampler2D;"
      : "precision highp float;\nprecision highp int;\nprecision highp sampler2D;";
    if (body.includes(marker)) {
      body = body.replace(marker, `${marker}\nout vec4 fragColor;`);
    } else {
      body = `out vec4 fragColor;\n${body}`;
    }
  }
  return `#version 300 es\n${body}`;
}

export type ProgramBuild = {
  program: WebGLProgram;
  precision: "highp" | "mediump";
  log: string;
};

export function buildProgram(gl: SimGL, vertSource: string, fragSource: string): ProgramBuild {
  const preferHigh = fragmentPrecision(gl).highp;
  const order: Array<"highp" | "mediump"> = preferHigh ? ["highp", "mediump"] : ["mediump", "highp"];
  const errors: string[] = [];
  for (const precision of order) {
    try {
      const program = linkPrepared(gl, vertSource, fragSource, precision);
      return { program, precision, log: errors.length ? `recovered after ${errors.join(" | ")}` : "ok" };
    } catch (error) {
      errors.push(`${precision}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(errors.join(" | ") || "shader");
}

function linkPrepared(
  gl: SimGL,
  vertSource: string,
  fragSource: string,
  precision: "highp" | "mediump",
): WebGLProgram {
  const vs = compileShader(gl, prepareShader(gl, vertSource, "vert", precision), gl.VERTEX_SHADER);
  const fs = compileShader(gl, prepareShader(gl, fragSource, "frag", precision), gl.FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!program) throw new Error("program");
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || "link failed");
  }
  return program;
}

function compileShader(gl: SimGL, source: string, type: number): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("shader alloc");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || "compile failed");
  }
  return shader;
}

export function fragmentPrecision(gl: SimGL): { label: string; highp: boolean } {
  const high = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  const medium = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT);
  const highp = Boolean(high && high.precision > 0);
  const used = highp ? high : medium;
  const tier = highp ? "highp" : "mediump";
  if (!used) return { label: tier, highp };
  return {
    label: `${tier} (${used.precision} bit, range ${used.rangeMin}/${used.rangeMax})`,
    highp,
  };
}

function halfFloatType(gl: SimGL): number | null {
  if (isWebGL2(gl)) return (gl as unknown as WebGL2RenderingContext).HALF_FLOAT;
  const ext = gl.getExtension("OES_texture_half_float");
  return ext ? ext.HALF_FLOAT_OES : null;
}

function canRenderHalf(gl: SimGL): boolean {
  if (isWebGL2(gl)) {
    return Boolean(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
  }
  return Boolean(gl.getExtension("OES_texture_half_float") && gl.getExtension("EXT_color_buffer_half_float"));
}

function canRenderFloat(gl: SimGL): boolean {
  if (isWebGL2(gl)) return Boolean(gl.getExtension("EXT_color_buffer_float"));
  const tex = gl.getExtension("OES_texture_float");
  const color = gl.getExtension("WEBGL_color_buffer_float") || gl.getExtension("EXT_color_buffer_float");
  return Boolean(tex && color);
}

function linearExtension(gl: SimGL, kind: SimFormat["kind"]): boolean {
  if (kind === "rgba8") return true;
  if (kind === "float16") {
    if (isWebGL2(gl)) return true;
    return Boolean(gl.getExtension("OES_texture_half_float_linear"));
  }
  return Boolean(gl.getExtension("OES_texture_float_linear"));
}

function compileProbe(gl: SimGL, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function probeProgram(gl: SimGL, frag: string): WebGLProgram | null {
  const vert = compileProbe(
    gl,
    gl.VERTEX_SHADER,
    prepareShader(
      gl,
      `precision highp float;
attribute vec2 aPos;
varying vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`,
      "vert",
    ),
  );
  const fragment = compileProbe(gl, gl.FRAGMENT_SHADER, prepareShader(gl, frag, "frag"));
  if (!vert || !fragment) {
    if (vert) gl.deleteShader(vert);
    if (fragment) gl.deleteShader(fragment);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vert);
  gl.attachShader(prog, fragment);
  gl.bindAttribLocation(prog, 0, "aPos");
  gl.linkProgram(prog);
  gl.deleteShader(vert);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function makeProbeTarget(
  gl: SimGL,
  format: { type: number; internalFormat: number },
  filter: number,
  width: number,
  height: number,
): { tex: WebGLTexture; fbo: WebGLFramebuffer } | null {
  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, format.internalFormat, width, height, 0, gl.RGBA, format.type, null);
  if (gl.getError() !== gl.NO_ERROR) {
    gl.deleteTexture(tex);
    gl.deleteFramebuffer(fbo);
    return null;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!ok) {
    gl.deleteTexture(tex);
    gl.deleteFramebuffer(fbo);
    return null;
  }
  return { tex, fbo };
}

function readPixelByte(gl: SimGL, fbo: WebGLFramebuffer, x: number, y: number): number | null {
  const pixel = new Uint8Array(4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const err = gl.getError();
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (err !== gl.NO_ERROR) return null;
  return pixel[0];
}

function drawQuad(gl: SimGL, prog: WebGLProgram, buffer: WebGLBuffer): void {
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

function heightByte(height: number): number {
  return Math.round((height * 0.5 + 0.5) * 255);
}

function verifyFormat(
  gl: SimGL,
  format: { type: number; internalFormat: number; encode: number },
  wantLinear: boolean,
): boolean {
  const width = 4;
  const height = 4;
  const target = makeProbeTarget(gl, format, gl.NEAREST, width, height);
  const byteTex = gl.createTexture();
  const byteFbo = gl.createFramebuffer();
  const buffer = gl.createBuffer();
  if (!target || !byteTex || !byteFbo || !buffer) return false;

  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  gl.bindTexture(gl.TEXTURE_2D, byteTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, byteFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, byteTex, 0);
  const byteOk = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;

  const fill = probeProgram(
    gl,
    `precision highp float;
varying vec2 vUv;
uniform float uEncode;
uniform float uRamp;
void main(){
  float h = uRamp > 0.5 ? (vUv.x * 0.8 - 0.4) : -0.35;
  float stored = uEncode > 0.5 ? h * 0.25 + 0.5 : h;
  gl_FragColor = vec4(stored, stored, 0.0, 1.0);
}`,
  );
  const blit = probeProgram(
    gl,
    `precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform float uEncode;
uniform vec2 uOffset;
void main(){
  float raw = texture2D(uTex, vUv + uOffset).r;
  float h = uEncode > 0.5 ? raw * 4.0 - 2.0 : raw;
  gl_FragColor = vec4(h * 0.5 + 0.5, 0.0, 0.0, 1.0);
}`,
  );

  let ok = false;
  if (byteOk && fill && blit) {
    gl.useProgram(fill);
    gl.uniform1f(gl.getUniformLocation(fill, "uEncode"), format.encode);
    gl.uniform1f(gl.getUniformLocation(fill, "uRamp"), 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, width, height);
    drawQuad(gl, fill, buffer);

    const blitSample = (filter: number, offsetX: number, pixelX: number): number | null => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, byteFbo);
      gl.viewport(0, 0, width, height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, target.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.useProgram(blit);
      gl.uniform1i(gl.getUniformLocation(blit, "uTex"), 0);
      gl.uniform1f(gl.getUniformLocation(blit, "uEncode"), format.encode);
      gl.uniform2f(gl.getUniformLocation(blit, "uOffset"), offsetX, 0);
      drawQuad(gl, blit, buffer);
      return readPixelByte(gl, byteFbo, pixelX, 1);
    };

    const nearest = blitSample(gl.NEAREST, 0, 1);
    ok = nearest !== null && Math.abs(nearest - heightByte(-0.35)) <= 3;

    if (ok && format.encode < 0.5) {
      const direct = new Float32Array(4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.readPixels(1, 1, 1, 1, gl.RGBA, gl.FLOAT, direct);
      const directErr = gl.getError();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (directErr === gl.NO_ERROR && Number.isFinite(direct[0]) && Math.abs(direct[0]) > 0.01) {
        ok = Math.abs(direct[0] - -0.35) <= 0.03;
      }
    }

    if (ok && wantLinear) {
      gl.useProgram(fill);
      gl.uniform1f(gl.getUniformLocation(fill, "uEncode"), format.encode);
      gl.uniform1f(gl.getUniformLocation(fill, "uRamp"), 1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, width, height);
      gl.bindTexture(gl.TEXTURE_2D, target.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      drawQuad(gl, fill, buffer);

      gl.bindFramebuffer(gl.FRAMEBUFFER, byteFbo);
      gl.viewport(0, 0, width, height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, target.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.useProgram(blit);
      gl.uniform1i(gl.getUniformLocation(blit, "uTex"), 0);
      gl.uniform1f(gl.getUniformLocation(blit, "uEncode"), format.encode);
      gl.uniform2f(gl.getUniformLocation(blit, "uOffset"), 0.125, 0);
      drawQuad(gl, blit, buffer);

      const blended = readPixelByte(gl, byteFbo, 1, 1);
      const leftH = 0.375 * 0.8 - 0.4;
      const rightH = 0.625 * 0.8 - 0.4;
      const midH = (leftH + rightH) * 0.5;
      ok = blended !== null && Math.abs(blended - heightByte(midH)) <= 8;
    }
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.useProgram(null);
  if (fill) gl.deleteProgram(fill);
  if (blit) gl.deleteProgram(blit);
  gl.deleteBuffer(buffer);
  gl.deleteFramebuffer(target.fbo);
  gl.deleteTexture(target.tex);
  gl.deleteFramebuffer(byteFbo);
  gl.deleteTexture(byteTex);
  while (gl.getError() !== gl.NO_ERROR) {
    // Drain probe errors so the real sim starts clean.
  }
  return ok;
}

function formatCandidate(
  gl: SimGL,
  kind: SimFormat["kind"],
): { type: number; internalFormat: number; encode: number } | null {
  const webgl2 = isWebGL2(gl);
  if (kind === "rgba8") {
    return { type: gl.UNSIGNED_BYTE, internalFormat: gl.RGBA, encode: 1 };
  }
  if (kind === "float16") {
    const type = halfFloatType(gl);
    if (type === null || !canRenderHalf(gl)) return null;
    return { type, internalFormat: webgl2 ? RGBA16F : gl.RGBA, encode: 0 };
  }
  if (!canRenderFloat(gl)) return null;
  return { type: gl.FLOAT, internalFormat: webgl2 ? RGBA32F : gl.RGBA, encode: 0 };
}

function accept(
  kind: SimFormat["kind"],
  candidate: { type: number; internalFormat: number; encode: number },
  linear: boolean,
): SimFormat {
  return {
    kind,
    type: candidate.type,
    internalFormat: candidate.internalFormat,
    linear,
    encode: candidate.encode,
    label: `${kind}${linear ? "+linear" : "+nearest"}`,
  };
}

export function chooseSimFormat(gl: SimGL): SimFormat {
  const float32 = formatCandidate(gl, "float32");
  if (float32 && linearExtension(gl, "float32") && verifyFormat(gl, float32, true)) {
    return accept("float32", float32, true);
  }

  const float16 = formatCandidate(gl, "float16");
  if (float16) {
    if (linearExtension(gl, "float16") && verifyFormat(gl, float16, true)) {
      return accept("float16", float16, true);
    }
    if (verifyFormat(gl, float16, false)) {
      return accept("float16", float16, false);
    }
  }

  const rgba8 = formatCandidate(gl, "rgba8");
  if (rgba8 && verifyFormat(gl, rgba8, true)) return accept("rgba8", rgba8, true);
  if (rgba8 && verifyFormat(gl, rgba8, false)) return accept("rgba8", rgba8, false);

  return {
    kind: "rgba8",
    type: gl.UNSIGNED_BYTE,
    internalFormat: gl.RGBA,
    linear: true,
    encode: 1,
    label: "rgba8+linear",
  };
}

export function createSimTexture(gl: SimGL, width: number, height: number, format: SimFormat): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new Error("texture");
  const w = Math.max(1, width | 0);
  const h = Math.max(1, height | 0);
  const filter = format.linear ? gl.LINEAR : gl.NEAREST;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, format.internalFormat, w, h, 0, gl.RGBA, format.type, null);
  return tex;
}

export class SimClock {
  private last = 0;
  private accum = 0;

  ticks(now = performance.now()): number {
    if (this.last === 0) {
      this.last = now;
      return 1;
    }
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.accum += dt;
    let count = 0;
    const step = 1 / 60;
    while (this.accum >= step && count < 2) {
      this.accum -= step;
      count += 1;
    }
    if (this.accum > step) this.accum = 0;
    return count;
  }
}

export type PartDebugInfo = {
  webgl: string;
  shader: string;
  canvas: string;
  dpr: string;
  reducedMotion: boolean;
  fallback: boolean;
  lastPointer: string;
  frames: number;
  highp: string;
};

export function mountPartDebug(read: () => PartDebugInfo): void {
  if (!new URLSearchParams(window.location.search).has("debug")) return;
  const el = document.createElement("pre");
  el.id = "sim-debug";
  el.setAttribute(
    "style",
    "position:fixed;left:8px;bottom:8px;z-index:20;margin:0;padding:8px 10px;max-width:min(92vw,420px);background:rgba(8,8,8,0.82);color:#f7f3ea;font:12px/1.35 ui-monospace,monospace;white-space:pre-wrap;pointer-events:none;border-radius:8px;",
  );
  document.body.appendChild(el);
  const paint = (): void => {
    const info = read();
    el.textContent = [
      `webgl: ${info.webgl}`,
      `shader: ${info.shader}`,
      `highp: ${info.highp}`,
      `canvas: ${info.canvas}`,
      `dpr: ${info.dpr}`,
      `reduced-motion: ${info.reducedMotion ? "yes" : "no"}`,
      `fallback: ${info.fallback ? "yes" : "no"}`,
      `pointer: ${info.lastPointer}`,
      `frames: ${info.frames}`,
    ].join("\n");
  };
  paint();
  window.setInterval(paint, 250);
}

export function mountSimDebug(read: () => SimDebugInfo | null): void {
  if (!new URLSearchParams(window.location.search).has("debug")) return;
  const el = document.createElement("pre");
  el.id = "sim-debug";
  el.setAttribute(
    "style",
    "position:fixed;left:8px;bottom:8px;z-index:20;margin:0;padding:8px 10px;max-width:min(92vw,420px);background:rgba(8,8,8,0.82);color:#f7f3ea;font:12px/1.35 ui-monospace,monospace;white-space:pre-wrap;pointer-events:none;border-radius:8px;",
  );
  document.body.appendChild(el);
  const paint = (): void => {
    const info = read();
    if (!info) {
      el.textContent = "sim debug: renderer unavailable";
      return;
    }
    el.textContent = [
      `webgl2: ${info.webgl2 ? "yes" : "no"}`,
      `format: ${info.format}`,
      `filter: ${info.linear ? "linear" : "nearest"}`,
      `manual bilinear: ${info.manualFilter ? "yes" : "no"}`,
      `encode: ${info.encode ? "rgba8 pack" : "raw float"}`,
      `precision: ${info.precision}`,
      `highp: ${info.highp ? "yes" : "no"}`,
      `canvas: ${info.canvas}`,
      `sim: ${info.sim}`,
      `dpr: ${info.dpr}`,
      `ext: ${info.extensions}`,
    ].join("\n");
  };
  paint();
  window.setInterval(paint, 500);
}

export function extensionSummary(gl: SimGL): string {
  const names = [
    "OES_texture_float",
    "OES_texture_float_linear",
    "OES_texture_half_float",
    "OES_texture_half_float_linear",
    "WEBGL_color_buffer_float",
    "EXT_color_buffer_float",
    "EXT_color_buffer_half_float",
  ];
  return names.map((name) => `${name}:${gl.getExtension(name) ? "yes" : "no"}`).join(" ");
}
