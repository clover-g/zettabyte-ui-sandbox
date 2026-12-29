import {
  createSimContext,
  extensionSummary,
  fragmentPrecision,
  prepareShader,
  type SimDebugInfo,
  type SimGL,
} from "../gl-sim";
import { IMAGE_H, IMAGE_W, POINT_COUNT } from "./shape";
import { blobFrag, blobVert } from "./shaders";
import type { BlobSnapshot } from "./sim";

const RADIUS_SCALE = 512;

export class BlobRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: SimGL;
  private webgl2: boolean;
  private program: WebGLProgram;
  private garden: WebGLTexture;
  private text: WebGLTexture;
  private radii: WebGLTexture;
  private radiusBytes = new Uint8Array(POINT_COUNT * 4);
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private textCanvas: HTMLCanvasElement;
  private textCtx: CanvasRenderingContext2D;
  private lastTextX = -9999;
  private lastTextY = -9999;
  private lastFit = -1;
  private fit = 1;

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
    this.program = this.link();
    this.garden = this.makeTexture();
    this.text = this.makeTexture();
    this.radii = this.makeTexture();
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.radii);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.NEAREST);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.NEAREST);

    const textCanvas = document.createElement("canvas");
    textCanvas.width = IMAGE_W;
    textCanvas.height = IMAGE_H;
    const ctx = textCanvas.getContext("2d");
    if (!ctx) throw new Error("text");
    this.textCanvas = textCanvas;
    this.textCtx = ctx;

    const buf = this.gl.createBuffer();
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, buf);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), this.gl.STATIC_DRAW);
    const loc = this.gl.getAttribLocation(this.program, "aPos");
    this.gl.enableVertexAttribArray(loc);
    this.gl.vertexAttribPointer(loc, 2, this.gl.FLOAT, false, 0, 0);
  }

  async loadGarden(url: string): Promise<void> {
    const image = await loadImage(url);
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.garden);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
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
    this.fit = fit;
  }

  draw(blob: BlobSnapshot): void {
    this.uploadRadii(blob.radii);
    this.uploadText(blob.cx, blob.cy);
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.garden);
    gl.uniform1i(gl.getUniformLocation(this.program, "uGarden"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.text);
    gl.uniform1i(gl.getUniformLocation(this.program, "uText"), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.radii);
    gl.uniform1i(gl.getUniformLocation(this.program, "uRadii"), 2);
    gl.uniform2f(gl.getUniformLocation(this.program, "uResolution"), this.cssW, this.cssH);
    gl.uniform2f(gl.getUniformLocation(this.program, "uCenter"), blob.cx, blob.cy);
    gl.uniform1f(gl.getUniformLocation(this.program, "uFit"), this.fit);
    gl.uniform1f(gl.getUniformLocation(this.program, "uDpr"), this.dpr);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  debugInfo(): SimDebugInfo {
    const precision = fragmentPrecision(this.gl);
    return {
      webgl2: this.webgl2,
      format: "cpu soft-body, rgba8 textures",
      linear: true,
      manualFilter: true,
      encode: 0,
      precision: precision.label,
      highp: precision.highp,
      extensions: extensionSummary(this.gl),
      canvas: `${this.canvas.width}x${this.canvas.height}`,
      sim: `${POINT_COUNT} pts @ 120Hz`,
      dpr: String(this.dpr),
    };
  }

  private uploadRadii(radii: Float32Array): void {
    for (let i = 0; i < POINT_COUNT; i += 1) {
      const r = Math.max(0, Math.min(RADIUS_SCALE, radii[i] ?? 0));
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

  private uploadText(cx: number, cy: number): void {
    if (Math.hypot(cx - this.lastTextX, cy - this.lastTextY) < 0.15 && Math.abs(this.fit - this.lastFit) < 0.001) return;
    this.lastTextX = cx;
    this.lastTextY = cy;
    this.lastFit = this.fit;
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
    ctx.fillText("ui-sandbox", cx, cy + 7 * this.fit);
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

  private link(): WebGLProgram {
    const gl = this.gl;
    const vs = compile(gl, prepareShader(gl, blobVert, "vert"), gl.VERTEX_SHADER);
    const fs = compile(gl, prepareShader(gl, blobFrag, "frag"), gl.FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!program) throw new Error("program");
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || "link");
    }
    return program;
  }
}

function compile(gl: SimGL, source: string, type: number): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || "compile");
  }
  return shader;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(url));
    image.src = url;
  });
}
