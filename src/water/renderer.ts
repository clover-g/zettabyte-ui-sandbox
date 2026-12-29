import {
  chooseSimFormat,
  createSimContext,
  createSimTexture,
  extensionSummary,
  fragmentPrecision,
  prepareShader,
  SimClock,
  type SimDebugInfo,
  type SimFormat,
  type SimGL,
} from "../gl-sim";
import { displayFrag, fullscreenVert, simFrag } from "./shaders";

export type Drop = { x: number; y: number; radius: number; strength: number };

type Target = {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
};

const SIM_LONG = 320;
const DROP_BATCH = 12;

function compile(gl: SimGL, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("shader");
  gl.shaderSource(shader, prepareShader(gl, source, type === gl.VERTEX_SHADER ? "vert" : "frag"));
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "compile failed";
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function program(gl: SimGL, vert: string, frag: string): WebGLProgram {
  const vs = compile(gl, gl.VERTEX_SHADER, vert);
  const fs = compile(gl, gl.FRAGMENT_SHADER, frag);
  const prog = gl.createProgram();
  if (!prog) throw new Error("program");
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.bindAttribLocation(prog, 0, "aPos");
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) ?? "link failed";
    gl.deleteProgram(prog);
    throw new Error(log);
  }
  return prog;
}

export class LiquidRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: SimGL;
  private webgl2 = false;
  private simProg: WebGLProgram;
  private displayProg: WebGLProgram;
  private quad: WebGLBuffer;
  private bgTex: WebGLTexture;
  private imageSize = { w: 1, h: 1 };
  private format: SimFormat;
  private encode = 1;
  private clock = new SimClock();
  private simW = SIM_LONG;
  private simH = 180;
  private read: Target | null = null;
  private write: Target | null = null;
  private drops: Drop[] = [];
  private panel = { x: 0, y: 0, w: 1, h: 1, radius: 28 };
  private stacked = 0;
  private motion = 1;
  private dpr = 1;
  private renderScale = 1;
  private cssSize = { w: 1, h: 1 };
  private panelCss: { left: number; top: number; width: number; height: number; radius: number } | null = null;
  private frameGaps: number[] = [];
  private lastFrameAt = 0;
  private warmupFrames = 0;
  private ready = false;

  constructor(canvas: HTMLCanvasElement) {
    const created = createSimContext(canvas, {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!created) throw new Error("webgl unavailable");
    this.canvas = canvas;
    this.gl = created.gl;
    this.webgl2 = created.webgl2;
    this.format = chooseSimFormat(this.gl);
    this.encode = this.format.encode;
    this.canvas.dataset.simFormat = this.format.label;

    const gl = this.gl;
    this.simProg = program(gl, fullscreenVert, simFrag);
    this.displayProg = program(gl, fullscreenVert, displayFrag);

    const quad = gl.createBuffer();
    if (!quad) throw new Error("buffer");
    this.quad = quad;
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const bg = gl.createTexture();
    if (!bg) throw new Error("bg");
    this.bgTex = bg;
  }

  async loadBackground(url: string): Promise<void> {
    const image = await loadImage(url);
    const gl = this.gl;
    this.imageSize = { w: image.naturalWidth, h: image.naturalHeight };
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    this.ready = true;
  }

  setMotion(enabled: boolean): void {
    this.motion = enabled ? 1 : 0;
  }

  setStacked(stacked: boolean): void {
    this.stacked = stacked ? 1 : 0;
  }

  resize(cssWidth: number, cssHeight: number): void {
    this.cssSize = { w: cssWidth, h: cssHeight };
    this.applyCanvasSize();
    if (this.panelCss) this.applyPanel();
  }

  setPanel(rect: DOMRect, radiusCss: number): void {
    this.panelCss = {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      radius: radiusCss,
    };
    this.applyPanel();
    this.ensureSimSize(rect.width, rect.height);
  }

  simSize(): { w: number; h: number } {
    return { w: this.simW, h: this.simH };
  }

  debugInfo(): SimDebugInfo {
    const precision = fragmentPrecision(this.gl);
    return {
      webgl2: this.webgl2,
      format: this.format.label,
      linear: this.format.linear,
      manualFilter: !this.format.linear,
      encode: this.encode,
      precision: precision.label,
      highp: precision.highp,
      extensions: extensionSummary(this.gl),
      canvas: `${this.canvas.width}x${this.canvas.height}`,
      sim: `${this.simW}x${this.simH}`,
      dpr: this.dpr.toFixed(2),
    };
  }

  enqueueDrop(drop: Drop): void {
    this.drops.push(drop);
    if (this.drops.length > 64) this.drops.splice(0, this.drops.length - 64);
  }

  clearRipples(): void {
    this.drops = [];
    if (this.read) this.clearTarget(this.read);
    if (this.write) this.clearTarget(this.write);
  }

  frame(): void {
    if (!this.ready || !this.read) return;
    this.adaptScale();
    const ticks = this.clock.ticks();
    if (this.motion > 0.2) {
      for (let i = 0; i < ticks; i++) {
        this.stepSim();
        this.stepSim();
      }
    }

    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.displayProg);
    this.bindQuad(this.displayProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.uniform1i(gl.getUniformLocation(this.displayProg, "uBg"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.read.tex);
    gl.uniform1i(gl.getUniformLocation(this.displayProg, "uState"), 1);

    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uResolution"), this.canvas.width, this.canvas.height);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uImageSize"), this.imageSize.w, this.imageSize.h);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uSimTexel"), 1 / this.simW, 1 / this.simH);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uSimSize"), this.simW, this.simH);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uManual"), this.format.linear ? 0 : 1);
    gl.uniform4f(
      gl.getUniformLocation(this.displayProg, "uPanel"),
      this.panel.x,
      this.panel.y,
      this.panel.w,
      this.panel.h,
    );
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uRadius"), this.panel.radius);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uEncode"), this.encode);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uPerturbance"), 0.06);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uMotion"), this.motion);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uStacked"), this.stacked);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private applyCanvasSize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2) * this.renderScale;
    const width = Math.max(1, Math.round(Math.max(1, this.cssSize.w) * this.dpr));
    const height = Math.max(1, Math.round(Math.max(1, this.cssSize.h) * this.dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.canvas.style.width = `${this.cssSize.w}px`;
    this.canvas.style.height = `${this.cssSize.h}px`;
  }

  private applyPanel(): void {
    if (!this.panelCss) return;
    const dpr = this.dpr;
    const canvasH = this.canvas.height;
    const rect = this.panelCss;
    this.panel = {
      x: rect.left * dpr,
      y: canvasH - (rect.top + rect.height) * dpr,
      w: Math.max(1, rect.width * dpr),
      h: Math.max(1, rect.height * dpr),
      radius: rect.radius * dpr,
    };
  }

  private adaptScale(): void {
    const now = performance.now();
    this.warmupFrames += 1;
    if (this.warmupFrames < 16) {
      this.lastFrameAt = now;
      return;
    }
    if (this.lastFrameAt > 0) {
      this.frameGaps.push(now - this.lastFrameAt);
      if (this.frameGaps.length > 10) this.frameGaps.shift();
      if (this.frameGaps.length === 10 && this.renderScale > 0.56) {
        const avg = this.frameGaps.reduce((sum, gap) => sum + gap, 0) / this.frameGaps.length;
        if (avg > 32.5) {
          this.renderScale = Math.max(0.56, this.renderScale - 0.12);
          this.applyCanvasSize();
          this.applyPanel();
          this.frameGaps = [];
        }
      }
    }
    this.lastFrameAt = now;
  }

  private ensureSimSize(cssW: number, cssH: number): void {
    const aspect = cssW / Math.max(cssH, 1);
    let w: number;
    let h: number;
    if (aspect >= 1) {
      w = SIM_LONG;
      h = Math.max(96, Math.round(SIM_LONG / Math.max(aspect, 0.001)));
    } else {
      h = SIM_LONG;
      w = Math.max(96, Math.round(SIM_LONG * Math.max(aspect, 0.001)));
    }
    w = Math.max(1, w);
    h = Math.max(1, h);
    if (this.read && w === this.simW && h === this.simH) return;
    this.simW = w;
    this.simH = h;
    this.disposeTargets();
    this.read = this.makeTarget();
    this.write = this.makeTarget();
    this.clearRipples();
  }

  private makeTarget(): Target {
    const gl = this.gl;
    const tex = createSimTexture(gl, this.simW, this.simH, this.format);
    const fbo = gl.createFramebuffer();
    if (!fbo) throw new Error("fbo");
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      if (this.format.kind !== "rgba8") {
        this.format = {
          kind: "rgba8",
          type: gl.UNSIGNED_BYTE,
          internalFormat: gl.RGBA,
          linear: true,
          encode: 1,
          label: "rgba8+linear",
        };
        this.encode = 1;
        this.canvas.dataset.simFormat = this.format.label;
        gl.deleteTexture(tex);
        gl.deleteFramebuffer(fbo);
        return this.makeTarget();
      }
      throw new Error("framebuffer incomplete");
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo };
  }

  private clearTarget(target: Target): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, this.simW, this.simH);
    if (this.encode > 0.5) gl.clearColor(0.5, 0.5, 0.5, 1);
    else gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private stepSim(): void {
    if (!this.read || !this.write) return;
    const gl = this.gl;
    const batch = this.drops.splice(0, DROP_BATCH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.write.fbo);
    gl.viewport(0, 0, this.simW, this.simH);
    gl.useProgram(this.simProg);
    this.bindQuad(this.simProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.read.tex);
    gl.uniform1i(gl.getUniformLocation(this.simProg, "uState"), 0);
    gl.uniform2f(gl.getUniformLocation(this.simProg, "uTexel"), 1 / this.simW, 1 / this.simH);
    gl.uniform2f(gl.getUniformLocation(this.simProg, "uSimSize"), this.simW, this.simH);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uDamping"), 0.992);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uEncode"), this.encode);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uManual"), this.format.linear ? 0 : 1);
    gl.uniform1i(gl.getUniformLocation(this.simProg, "uDropCount"), batch.length);

    const packed = new Float32Array(DROP_BATCH * 4);
    for (let i = 0; i < batch.length; i++) {
      packed[i * 4] = batch[i].x;
      packed[i * 4 + 1] = batch[i].y;
      packed[i * 4 + 2] = batch[i].radius;
      packed[i * 4 + 3] = batch[i].strength;
    }
    gl.uniform4fv(gl.getUniformLocation(this.simProg, "uDrops"), packed);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const recycled = this.read;
    this.read = this.write;
    this.write = recycled;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private bindQuad(prog: WebGLProgram): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    const loc = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }

  private disposeTargets(): void {
    const gl = this.gl;
    for (const target of [this.read, this.write]) {
      if (!target) continue;
      gl.deleteTexture(target.tex);
      gl.deleteFramebuffer(target.fbo);
    }
    this.read = null;
    this.write = null;
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image"));
    image.src = url;
  });
}
