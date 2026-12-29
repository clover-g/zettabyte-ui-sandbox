import { buildProgram, createSimContext, fragmentPrecision, type SimGL } from "../gl-sim";
import { bubbleFrag, bubbleVert } from "./shaders";
import type { CardLayout } from "./card";

export class BubbleRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: SimGL;
  private program: WebGLProgram;
  private cardTex: WebGLTexture;
  private cssW = 1;
  private cssH = 1;
  dpr = 1;
  webgl2 = false;
  shaderLog = "ok";
  shaderPrecision: "highp" | "mediump" = "highp";
  highp = true;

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
    const built = buildProgram(this.gl, bubbleVert, bubbleFrag);
    this.program = built.program;
    this.shaderLog = built.log;
    this.shaderPrecision = built.precision;
    this.highp = fragmentPrecision(this.gl).highp;
    this.cardTex = this.makeTexture();

    const buf = this.gl.createBuffer();
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, buf);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), this.gl.STATIC_DRAW);
    const loc = this.gl.getAttribLocation(this.program, "aPos");
    this.gl.enableVertexAttribArray(loc);
    this.gl.vertexAttribPointer(loc, 2, this.gl.FLOAT, false, 0, 0);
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

  uploadCard(card: HTMLCanvasElement): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.cardTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, card);
  }

  draw(
    layout: CardLayout,
    pointerX: number,
    pointerY: number,
    near: number,
    time: number,
    motion: number,
    pulse: number,
  ): void {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.cardTex);
    gl.uniform1i(gl.getUniformLocation(this.program, "uCard"), 0);
    gl.uniform2f(gl.getUniformLocation(this.program, "uResolution"), this.cssW, this.cssH);
    gl.uniform2f(gl.getUniformLocation(this.program, "uCenter"), layout.x + layout.w * 0.5, layout.y + layout.h * 0.5);
    gl.uniform2f(gl.getUniformLocation(this.program, "uHalf"), layout.w * 0.5, layout.h * 0.5);
    gl.uniform1f(gl.getUniformLocation(this.program, "uRadius"), layout.radius);
    gl.uniform2f(gl.getUniformLocation(this.program, "uPointer"), pointerX, pointerY);
    gl.uniform1f(gl.getUniformLocation(this.program, "uNear"), near);
    gl.uniform1f(gl.getUniformLocation(this.program, "uTime"), time);
    gl.uniform1f(gl.getUniformLocation(this.program, "uMotion"), motion);
    gl.uniform1f(gl.getUniformLocation(this.program, "uPulse"), pulse);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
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
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([20, 20, 24, 255]));
    return tex;
  }

  canvasSize(): string {
    return `${this.canvas.width}x${this.canvas.height}`;
  }
}
