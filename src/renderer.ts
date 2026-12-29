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
} from "./gl-sim";
import { displayFrag, fullscreenVert, simFrag } from "./shaders";

export type Drop = { x: number; y: number; strength: number };

type Target = {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
};

const SIM_MAX = 384;
const SIM_MIN = 224;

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
  private simW = SIM_MIN;
  private simH = SIM_MIN;
  private curr!: Target;
  private prev!: Target;
  private next!: Target;
  private drops: Drop[] = [];
  private panel = { x: 0, y: 0, w: 1, h: 1, radius: 18 };
  private stacked = 0;
  private motion = 1;
  private dpr = 1;
  private pointer = { x: 0.62, y: 0.58 };
  private touching = 0;
  private freshDrops: { x: number; y: number; born: number }[] = [];
  private quietFrames = 100;
  private ready = false;
  private cssW = 1;
  private cssH = 1;
  private panelCss: { left: number; top: number; width: number; height: number; radius: number } | null = null;
  private quality = 1;
  private slowFrames = 0;
  private fastFrames = 0;
  private flash = 0;
  private flashHold = 0;

  constructor(canvas: HTMLCanvasElement) {
    const created = createSimContext(canvas, {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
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
    this.motion = enabled ? 1 : 0.08;
  }

  setStacked(stacked: boolean): void {
    this.stacked = stacked ? 1 : 0;
  }

  setPointer(x: number, y: number): void {
    this.pointer.x = Math.min(1, Math.max(0, x));
    this.pointer.y = Math.min(1, Math.max(0, y));
  }

  setTouching(active: boolean): void {
    this.touching = active ? 1 : 0;
  }

  resize(cssWidth: number, cssHeight: number): void {
    this.cssW = cssWidth;
    this.cssH = cssHeight;
    this.applyCanvasSize();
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

  pulseFlash(): void {
    this.flash = 1;
    this.flashHold = 12;
  }

  noteFrame(frameMs: number): void {
    if (frameMs > 220) return;
    if (frameMs > 34) {
      this.slowFrames += 1;
      this.fastFrames = 0;
      if (this.slowFrames >= 18 && this.quality > 0.62) {
        this.quality = Math.max(0.62, this.quality - 0.12);
        this.slowFrames = 0;
        this.applyCanvasSize();
        this.applyPanel();
      }
    } else if (frameMs < 22) {
      this.fastFrames += 1;
      this.slowFrames = 0;
      if (this.fastFrames >= 48 && this.quality < 1) {
        this.quality = Math.min(1, this.quality + 0.1);
        this.fastFrames = 0;
        this.applyCanvasSize();
        this.applyPanel();
      }
    } else {
      this.slowFrames = 0;
      this.fastFrames = 0;
    }
  }

  private applyCanvasSize(): void {
    const cap = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = Math.max(0.75, cap * this.quality);
    const width = Math.max(1, Math.round(Math.max(1, this.cssW) * this.dpr));
    const height = Math.max(1, Math.round(Math.max(1, this.cssH) * this.dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.canvas.style.width = `${this.cssW}px`;
    this.canvas.style.height = `${this.cssH}px`;
    this.canvas.dataset.dpr = this.dpr.toFixed(2);
    this.canvas.dataset.quality = this.quality.toFixed(2);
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
    this.ensureSimSize(rect.width * dpr, rect.height * dpr);
    this.canvas.dataset.sim = `${this.simW}x${this.simH}`;
  }

  enqueueDrop(drop: Drop): void {
    this.drops.push(drop);
    this.freshDrops.push({ x: drop.x, y: drop.y, born: performance.now() });
    this.quietFrames = 0;
    if (this.drops.length > 96) this.drops.splice(0, this.drops.length - 96);
    if (this.freshDrops.length > 32) this.freshDrops.splice(0, this.freshDrops.length - 32);
  }

  clearRipples(): void {
    this.drops = [];
    this.freshDrops = [];
    this.quietFrames = 100;
    this.clearTarget(this.curr);
    this.clearTarget(this.prev);
    this.clearTarget(this.next);
  }

  frame(): void {
    if (!this.ready) return;
    const gl = this.gl;
    const ticks = this.clock.ticks();
    if (this.motion > 0.2 && this.quietFrames < 100) {
      for (let i = 0; i < ticks; i++) {
        this.stepSim();
        if (this.drops.length === 0) this.quietFrames += 1;
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const pad = Math.ceil(52 * this.dpr);
    const sx = Math.max(0, Math.floor(this.panel.x - pad));
    const sy = Math.max(0, Math.floor(this.panel.y - pad));
    const sw = Math.min(this.canvas.width - sx, Math.ceil(this.panel.w + pad * 2));
    const sh = Math.min(this.canvas.height - sy, Math.ceil(this.panel.h + pad * 2));
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(sx, sy, Math.max(1, sw), Math.max(1, sh));
    gl.useProgram(this.displayProg);
    this.bindQuad(this.displayProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.uniform1i(gl.getUniformLocation(this.displayProg, "uBg"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.curr.tex);
    gl.uniform1i(gl.getUniformLocation(this.displayProg, "uHeight"), 1);

    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uResolution"), this.canvas.width, this.canvas.height);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uImageSize"), this.imageSize.w, this.imageSize.h);
    gl.uniform4f(
      gl.getUniformLocation(this.displayProg, "uPanel"),
      this.panel.x,
      this.panel.y,
      this.panel.w,
      this.panel.h,
    );
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uRadius"), this.panel.radius);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uEncode"), this.encode);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uManual"), this.format.linear ? 0 : 1);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uSimSize"), this.simW, this.simH);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uRefract"), 0.31);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uMotion"), this.motion);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uStacked"), this.stacked);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uQuiet"), this.quietFrames >= 100 ? 1 : 0);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uPointer"), this.pointer.x, this.pointer.y);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uTouch"), this.touching);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uDpr"), this.dpr);
    const now = performance.now();
    this.freshDrops = this.freshDrops.filter((drop) => now - drop.born < 150);
    const freshBatch = this.freshDrops.slice(-16);
    const freshPacked = new Float32Array(16 * 3);
    for (let i = 0; i < freshBatch.length; i++) {
      freshPacked[i * 3] = freshBatch[i].x;
      freshPacked[i * 3 + 1] = freshBatch[i].y;
      freshPacked[i * 3 + 2] = 1 - (now - freshBatch[i].born) / 150;
    }
    gl.uniform1i(gl.getUniformLocation(this.displayProg, "uFreshCount"), freshBatch.length);
    gl.uniform3fv(gl.getUniformLocation(this.displayProg, "uFreshDrops"), freshPacked);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uCoverBias"), 0, 0);
    if (this.flashHold > 0) {
      this.flash = this.flashHold / 12;
      this.flashHold -= 1;
    } else {
      this.flash = 0;
    }
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uFlash"), this.flash);
    this.canvas.dataset.flash = this.flash.toFixed(2);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.SCISSOR_TEST);
  }

  private ensureSimSize(cssW: number, cssH: number): void {
    const simLong = Math.round(Math.min(SIM_MAX, Math.max(SIM_MIN, SIM_MAX * this.quality)));
    const aspect = cssW / Math.max(cssH, 1);
    let w: number;
    let h: number;
    if (aspect >= 1) {
      w = simLong;
      h = Math.max(64, Math.round(simLong / Math.max(aspect, 0.001)));
    } else {
      h = simLong;
      w = Math.max(64, Math.round(simLong * Math.max(aspect, 0.001)));
    }
    w = Math.max(1, w);
    h = Math.max(1, h);
    if (this.curr && w === this.simW && h === this.simH) return;
    this.simW = w;
    this.simH = h;
    this.disposeTargets();
    this.curr = this.makeTarget();
    this.prev = this.makeTarget();
    this.next = this.makeTarget();
    this.clearRipples();
  }

  private makeTarget(): Target {
    const gl = this.gl;
    const tex = createSimTexture(gl, this.simW, this.simH, this.format);
    const fbo = gl.createFramebuffer();
    if (!fbo) throw new Error("fbo");
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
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
    const gl = this.gl;
    const batch = this.drops.splice(0, 16);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.next.fbo);
    gl.viewport(0, 0, this.simW, this.simH);
    gl.useProgram(this.simProg);
    this.bindQuad(this.simProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.prev.tex);
    gl.uniform1i(gl.getUniformLocation(this.simProg, "uPrev"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.curr.tex);
    gl.uniform1i(gl.getUniformLocation(this.simProg, "uCurr"), 1);
    gl.uniform2f(gl.getUniformLocation(this.simProg, "uTexel"), 1 / this.simW, 1 / this.simH);
    gl.uniform2f(gl.getUniformLocation(this.simProg, "uSimSize"), this.simW, this.simH);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uDamping"), 0.954);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uEncode"), this.encode);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uManual"), this.format.linear ? 0 : 1);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uDropRadius"), 0.054);
    gl.uniform1i(gl.getUniformLocation(this.simProg, "uDropCount"), batch.length);

    const packed = new Float32Array(16 * 3);
    for (let i = 0; i < batch.length; i++) {
      packed[i * 3] = batch[i].x;
      packed[i * 3 + 1] = batch[i].y;
      packed[i * 3 + 2] = batch[i].strength;
    }
    gl.uniform3fv(gl.getUniformLocation(this.simProg, "uDrops"), packed);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const recycled = this.prev;
    this.prev = this.curr;
    this.curr = this.next;
    this.next = recycled;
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
    for (const target of [this.curr, this.prev, this.next]) {
      if (!target) continue;
      gl.deleteTexture(target.tex);
      gl.deleteFramebuffer(target.fbo);
    }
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
