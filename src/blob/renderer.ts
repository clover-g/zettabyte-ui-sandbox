import {
  buildProgram,
  chooseSimFormat,
  createSimContext,
  createSimTexture,
  extensionSummary,
  fragmentPrecision,
  SimClock,
  type SimDebugInfo,
  type SimFormat,
  type SimGL,
} from "../gl-sim";
import {
  BREATH_MAX,
  GARDEN_FOCAL,
  IMAGE_H,
  IMAGE_W,
  POINT_COUNT,
  REST_CENTER,
  blobHalfExtents,
  restRadius,
} from "./shape";
import { blobFrag, blobSimFrag, blobVert } from "./shaders";

const RADIUS_SCALE = 512;
const SIM_LONG = 384;

type Target = {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
};

type Drop = { x: number; y: number; strength: number };

export class BlobRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: SimGL;
  private webgl2: boolean;
  private simProg: WebGLProgram;
  private displayProg: WebGLProgram;
  private garden: WebGLTexture;
  private text: WebGLTexture;
  private radii: WebGLTexture;
  private radiusBytes = new Uint8Array(POINT_COUNT * 4);
  private format: SimFormat;
  private encode = 1;
  private clock = new SimClock();
  private simW = SIM_LONG;
  private simH = SIM_LONG;
  private curr!: Target;
  private prev!: Target;
  private next!: Target;
  private drops: Drop[] = [];
  private quietFrames = 100;
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private fit = 1;
  private breath = 1;
  private motion = 1;
  private pointer = { x: REST_CENTER.x, y: REST_CENTER.y };
  private touching = 0;
  private blobMin = { x: 0, y: 0 };
  private blobMax = { x: 1, y: 1 };
  private textCanvas: HTMLCanvasElement;
  private textCtx: CanvasRenderingContext2D;
  private gardenW = 1920;
  private gardenH = 1200;
  private gardenReady = false;
  private quad: WebGLBuffer;
  shaderLog = "ok";
  shaderPrecision: "highp" | "mediump" = "highp";

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const created = createSimContext(canvas, {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    });
    if (!created) throw new Error("webgl");
    this.gl = created.gl;
    this.webgl2 = created.webgl2;
    this.format = chooseSimFormat(this.gl);
    this.encode = this.format.encode;
    this.canvas.dataset.simFormat = this.format.label;

    const sim = buildProgram(this.gl, blobVert, blobSimFrag);
    const display = buildProgram(this.gl, blobVert, blobFrag);
    this.simProg = sim.program;
    this.displayProg = display.program;
    this.shaderPrecision = display.precision;
    this.shaderLog = sim.log === "ok" && display.log === "ok" ? "ok" : `${sim.log} | ${display.log}`;

    this.garden = this.makeTexture();
    this.text = this.makeTexture();
    this.radii = this.makeTexture();
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.radii);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.NEAREST);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.NEAREST);
    this.uploadRestRadii();

    const textCanvas = document.createElement("canvas");
    textCanvas.width = IMAGE_W;
    textCanvas.height = IMAGE_H;
    const ctx = textCanvas.getContext("2d");
    if (!ctx) throw new Error("text");
    this.textCanvas = textCanvas;
    this.textCtx = ctx;
    this.uploadText();

    const buf = this.gl.createBuffer();
    if (!buf) throw new Error("buffer");
    this.quad = buf;
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, buf);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), this.gl.STATIC_DRAW);
    this.updateBounds();
  }

  async loadGarden(url: string): Promise<void> {
    const image = await loadImage(url);
    this.gardenW = image.naturalWidth || image.width;
    this.gardenH = image.naturalHeight || image.height;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.garden);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    this.gardenReady = true;
  }

  resize(cssW: number, cssH: number): void {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(this.cssW * this.dpr));
    const h = Math.max(1, Math.round(this.cssH * this.dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.canvas.style.width = `${this.cssW}px`;
    this.canvas.style.height = `${this.cssH}px`;
    this.gl.viewport(0, 0, w, h);
  }

  setFit(fit: number): void {
    if (Math.abs(fit - this.fit) < 0.0005 && this.curr) return;
    this.fit = fit;
    this.updateBounds();
    this.uploadText();
  }

  setBreath(breath: number): void {
    this.breath = breath;
  }

  setMotion(enabled: boolean): void {
    this.motion = enabled ? 1 : 0.62;
  }

  setPointer(imgX: number, imgY: number, touching: boolean): void {
    this.pointer.x = imgX;
    this.pointer.y = imgY;
    this.touching = touching ? 1 : 0;
  }

  redrawText(): void {
    this.uploadText();
  }

  simUvFromImage(imgX: number, imgY: number): { x: number; y: number } {
    const spanX = Math.max(1, this.blobMax.x - this.blobMin.x);
    const spanY = Math.max(1, this.blobMax.y - this.blobMin.y);
    return {
      x: (imgX - this.blobMin.x) / spanX,
      y: 1 - (imgY - this.blobMin.y) / spanY,
    };
  }

  enqueueDrop(imgX: number, imgY: number, strength: number): void {
    const uv = this.simUvFromImage(imgX, imgY);
    this.drops.push({ x: uv.x, y: uv.y, strength });
    this.quietFrames = 0;
    if (this.drops.length > 96) this.drops.splice(0, this.drops.length - 96);
  }

  clearRipples(): void {
    this.drops = [];
    this.quietFrames = 100;
    this.clearTarget(this.curr);
    this.clearTarget(this.prev);
    this.clearTarget(this.next);
  }

  frame(): void {
    if (!this.gardenReady) return;
    const ticks = this.clock.ticks();
    if (this.quietFrames < 100) {
      for (let i = 0; i < ticks; i += 1) {
        this.stepSim();
        if (this.drops.length === 0) this.quietFrames += 1;
      }
    }
    this.draw();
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
      dpr: String(this.dpr),
    };
  }

  private updateBounds(): void {
    const half = blobHalfExtents();
    const pad = 18;
    const scale = this.fit * (1 + BREATH_MAX);
    this.blobMin = {
      x: REST_CENTER.x - half.x * scale - pad,
      y: REST_CENTER.y - half.y * scale - pad,
    };
    this.blobMax = {
      x: REST_CENTER.x + half.x * scale + pad,
      y: REST_CENTER.y + half.y * scale + pad,
    };
    this.ensureSimSize();
  }

  private ensureSimSize(): void {
    const spanX = Math.max(1, this.blobMax.x - this.blobMin.x);
    const spanY = Math.max(1, this.blobMax.y - this.blobMin.y);
    const aspect = spanX / spanY;
    let w: number;
    let h: number;
    if (aspect >= 1) {
      w = SIM_LONG;
      h = Math.max(64, Math.round(SIM_LONG / aspect));
    } else {
      h = SIM_LONG;
      w = Math.max(64, Math.round(SIM_LONG * aspect));
    }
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
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.radii);
    gl.uniform1i(gl.getUniformLocation(this.simProg, "uRadii"), 2);
    gl.uniform2f(gl.getUniformLocation(this.simProg, "uTexel"), 1 / this.simW, 1 / this.simH);
    gl.uniform2f(gl.getUniformLocation(this.simProg, "uSimSize"), this.simW, this.simH);
    gl.uniform2f(gl.getUniformLocation(this.simProg, "uCenter"), REST_CENTER.x, REST_CENTER.y);
    gl.uniform2f(gl.getUniformLocation(this.simProg, "uBlobMin"), this.blobMin.x, this.blobMin.y);
    gl.uniform2f(gl.getUniformLocation(this.simProg, "uBlobMax"), this.blobMax.x, this.blobMax.y);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uFit"), this.fit);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uBreath"), this.breath);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uDamping"), 0.954);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uEncode"), this.encode);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uManual"), this.format.linear ? 0 : 1);
    gl.uniform1f(gl.getUniformLocation(this.simProg, "uDropRadius"), 0.054);
    gl.uniform1i(gl.getUniformLocation(this.simProg, "uDropCount"), batch.length);

    const packed = new Float32Array(16 * 3);
    for (let i = 0; i < batch.length; i += 1) {
      packed[i * 3] = batch[i]?.x ?? 0;
      packed[i * 3 + 1] = batch[i]?.y ?? 0;
      packed[i * 3 + 2] = batch[i]?.strength ?? 0;
    }
    gl.uniform3fv(gl.getUniformLocation(this.simProg, "uDrops"), packed);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const recycled = this.prev;
    this.prev = this.curr;
    this.curr = this.next;
    this.next = recycled;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private draw(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.displayProg);
    this.bindQuad(this.displayProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.garden);
    gl.uniform1i(gl.getUniformLocation(this.displayProg, "uGarden"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.text);
    gl.uniform1i(gl.getUniformLocation(this.displayProg, "uText"), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.radii);
    gl.uniform1i(gl.getUniformLocation(this.displayProg, "uRadii"), 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.curr.tex);
    gl.uniform1i(gl.getUniformLocation(this.displayProg, "uHeight"), 3);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uResolution"), this.cssW, this.cssH);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uCenter"), REST_CENTER.x, REST_CENTER.y);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uGardenSize"), this.gardenW, this.gardenH);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uFocal"), GARDEN_FOCAL.x, GARDEN_FOCAL.y);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uBlobMin"), this.blobMin.x, this.blobMin.y);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uBlobMax"), this.blobMax.x, this.blobMax.y);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uSimSize"), this.simW, this.simH);
    gl.uniform2f(gl.getUniformLocation(this.displayProg, "uPointer"), this.pointer.x, this.pointer.y);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uFit"), this.fit);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uBreath"), this.breath);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uDpr"), this.dpr);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uEncode"), this.encode);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uManual"), this.format.linear ? 0 : 1);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uQuiet"), this.quietFrames >= 100 ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uMotion"), this.motion);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uTouch"), this.touching);
    gl.uniform1f(gl.getUniformLocation(this.displayProg, "uRefract"), 0.31);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private bindQuad(prog: WebGLProgram): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    const loc = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }

  private uploadRestRadii(): void {
    for (let i = 0; i < POINT_COUNT; i += 1) {
      const r = Math.max(0, Math.min(RADIUS_SCALE, restRadius(i)));
      const packed = Math.round((r / RADIUS_SCALE) * 65535);
      this.radiusBytes[i * 4] = (packed >> 8) & 255;
      this.radiusBytes[i * 4 + 1] = packed & 255;
      this.radiusBytes[i * 4 + 2] = 0;
      this.radiusBytes[i * 4 + 3] = 255;
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.radii);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, POINT_COUNT, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.radiusBytes);
  }

  private uploadText(): void {
    const ctx = this.textCtx;
    ctx.clearRect(0, 0, IMAGE_W, IMAGE_H);
    ctx.save();
    const size = Math.max(18, 70 * this.fit);
    ctx.font = `500 ${size}px "Cormorant Garamond", "Noto Serif", "Liberation Serif", serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(86, 70, 48, 0.38)";
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 1.5;
    ctx.fillStyle = "rgba(244, 234, 217, 1)";
    ctx.fillText("ui-sandbox", REST_CENTER.x, REST_CENTER.y + 7 * this.fit);
    ctx.restore();
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.text);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.textCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  }

  private makeTexture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) throw new Error("texture");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    return tex;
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
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(url));
    image.src = url;
  });
}
