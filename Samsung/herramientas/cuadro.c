// Convierte un cuadro completo de H.264 o HEVC en una imagen chica. Hecho con FFmpeg (LGPL 2.1).
#include <libavcodec/avcodec.h>
#include <libavutil/imgutils.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <emscripten.h>
static AVCodecContext *c; static uint8_t *out; static int W, H; static uint8_t curve[4096]; static int ready = -1;
EMSCRIPTEN_KEEPALIVE uint8_t *pide(int n) { return calloc(1, n + 64); }
EMSCRIPTEN_KEEPALIVE void suelta(uint8_t *p) { free(p); }
EMSCRIPTEN_KEEPALIVE int ancho(void) { return W; }
EMSCRIPTEN_KEEPALIVE int alto(void) { return H; }
EMSCRIPTEN_KEEPALIVE int abre(int hevc, const uint8_t *x, int n) {
  avcodec_free_context(&c); const AVCodec *d = avcodec_find_decoder(hevc ? AV_CODEC_ID_HEVC : AV_CODEC_ID_H264); if (!d) return -1;
  c = avcodec_alloc_context3(d); c->extradata = av_mallocz(n + AV_INPUT_BUFFER_PADDING_SIZE); memcpy(c->extradata, x, n); c->extradata_size = n;
  c->thread_count = 1; c->skip_loop_filter = AVDISCARD_ALL; c->flags |= AV_CODEC_FLAG_LOW_DELAY; c->flags2 |= AV_CODEC_FLAG2_FAST; c->err_recognition = 0;
  return avcodec_open2(c, d, 0);
}
// PQ (HDR) a una pantalla normal, o tal cual
static void curva(int pq) {
  if (ready == pq) return; ready = pq;
  for (int i = 0; i < 4096; i++) { double v = i / 4095.0;
    if (pq) { double p = pow(v, 1 / 78.84375), l = pow(fmax(p - 0.8359375, 0) / (18.8515625 - 18.6875 * p), 1 / 0.1593017578125) * 10000 / 203; l = l * (1 + l / 16) / (1 + l * 0.75); v = pow(fmin(l, 1), 1 / 2.2); }
    curve[i] = (uint8_t)(fmin(1, v) * 255 + 0.5); }
}
static inline int lim(int v) { return v < 0 ? 0 : v > 4095 ? 4095 : v; }
EMSCRIPTEN_KEEPALIVE uint8_t *cuadro(const uint8_t *x, int n, int w) {
  AVPacket *p = av_packet_alloc(); AVFrame *f = av_frame_alloc(); uint8_t *r = 0; avcodec_flush_buffers(c);
  p->data = (uint8_t *)x; p->size = n; p->flags = AV_PKT_FLAG_KEY;
  if (avcodec_send_packet(c, p) >= 0) { avcodec_send_packet(c, 0); if (avcodec_receive_frame(c, f) >= 0) {
    int ten = f->format == AV_PIX_FMT_YUV420P10, eight = f->format == AV_PIX_FMT_YUV420P || f->format == AV_PIX_FMT_YUVJ420P;
    if (ten || eight) {
      if (w > f->width) w = f->width; W = w; H = w * f->height / f->width; out = realloc(out, W * H * 4); r = out; curva(f->color_trc == AVCOL_TRC_SMPTE2084);
      int wide = f->colorspace == AVCOL_SPC_BT2020_NCL, sd = f->colorspace == AVCOL_SPC_SMPTE170M || f->colorspace == AVCOL_SPC_BT470BG, full = f->color_range == AVCOL_RANGE_JPEG; // coeficientes por 1024
      int rv = wide ? 1510 : sd ? 1436 : 1613, gu = wide ? 169 : sd ? 352 : 192, gv = wide ? 585 : sd ? 731 : 479, bu = wide ? 1927 : sd ? 1815 : 1900, step = f->width / W; if (step < 1) step = 1; int s = step > 4 ? 4 : step;
      for (int j = 0; j < H; j++) { int y0 = (int)((int64_t)j * f->height / H); for (int i = 0; i < W; i++) { int x0 = (int)((int64_t)i * f->width / W); int64_t Y = 0; int k = 0, U, V;
        for (int b = 0; b < s; b++) for (int a = 0; a < s; a++) { int yy = y0 + b * step / s, xx = x0 + a * step / s; if (yy >= f->height || xx >= f->width) continue; Y += ten ? ((uint16_t *)(f->data[0] + yy * f->linesize[0]))[xx] : f->data[0][yy * f->linesize[0] + xx] << 2; k++; }
        int cy = y0 / 2, cx = x0 / 2; if (ten) { U = ((uint16_t *)(f->data[1] + cy * f->linesize[1]))[cx]; V = ((uint16_t *)(f->data[2] + cy * f->linesize[2]))[cx]; } else { U = f->data[1][cy * f->linesize[1] + cx] << 2; V = f->data[2][cy * f->linesize[2] + cx] << 2; }
        int L = k ? (int)(Y / k) : 0; L = full ? L * 4 : (L - 64) * 4095 / 876; U = (U - 512) * 4095 / (full ? 1023 : 896); V = (V - 512) * 4095 / (full ? 1023 : 896);
        int R = lim(L + (rv * V >> 10)), G = lim(L - (gu * U >> 10) - (gv * V >> 10)), B = lim(L + (bu * U >> 10)); uint8_t *o = out + (j * W + i) * 4; o[0] = curve[R]; o[1] = curve[G]; o[2] = curve[B]; o[3] = 255; } }
    } } }
  av_frame_free(&f); av_packet_free(&p); return r;
}
