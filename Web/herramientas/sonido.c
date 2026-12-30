// Convierte Dolby (AC-3, E-AC-3), DTS y TrueHD a estéreo, en cuadros de FLAC que cualquier navegador abre. Hecho con FFmpeg (LGPL 2.1).
#include <libavcodec/avcodec.h>
#include <libavutil/channel_layout.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <emscripten.h>
#define API EMSCRIPTEN_KEEPALIVE
typedef struct { AVCodecContext *c; AVPacket *p; AVFrame *f; int16_t *pcm; int have, room, rate; uint8_t *out; int size; } S;
static uint8_t c8[256]; static uint16_t c16[256];
API uint8_t *pide(int n) { return calloc(1, n + 64); }
API void suelta(void *p) { free(p); }
API S *abre(int kind) {
  static const enum AVCodecID ids[] = { AV_CODEC_ID_AC3, AV_CODEC_ID_EAC3, AV_CODEC_ID_DTS, AV_CODEC_ID_TRUEHD, AV_CODEC_ID_MLP };
  av_log_set_level(AV_LOG_QUIET); if (!c8[1]) for (int i = 0; i < 256; i++) { int a = i, b = i << 8; for (int k = 0; k < 8; k++) { a = a & 128 ? a << 1 ^ 7 : a << 1; b = b & 0x8000 ? b << 1 ^ 0x8005 : b << 1; } c8[i] = a; c16[i] = b; }
  const AVCodec *d = avcodec_find_decoder(ids[kind]); if (!d) return 0; S *s = calloc(1, sizeof *s); s->c = avcodec_alloc_context3(d); s->c->thread_count = 1; s->p = av_packet_alloc(); s->f = av_frame_alloc(); s->out = malloc(4 * 65536 + 64);
  if (avcodec_open2(s->c, d, 0) < 0) { avcodec_free_context(&s->c); free(s->out); free(s); return 0; } return s;
}
API void cierra(S *s) { avcodec_free_context(&s->c); av_packet_free(&s->p); av_frame_free(&s->f); free(s->pcm); free(s->out); free(s); }
API void limpia(S *s) { avcodec_flush_buffers(s->c); s->have = 0; }
API int ritmo(S *s) { return s->rate; }
static inline float leer(const AVFrame *f, int ch, int i) {
  switch (f->format) { case AV_SAMPLE_FMT_FLTP: return ((float *)f->extended_data[ch])[i]; case AV_SAMPLE_FMT_S16P: return ((int16_t *)f->extended_data[ch])[i] / 32768.f; case AV_SAMPLE_FMT_S32P: return ((int32_t *)f->extended_data[ch])[i] / 2147483648.f;
    case AV_SAMPLE_FMT_FLT: return ((float *)f->data[0])[i * f->ch_layout.nb_channels + ch]; case AV_SAMPLE_FMT_S16: return ((int16_t *)f->data[0])[i * f->ch_layout.nb_channels + ch] / 32768.f; case AV_SAMPLE_FMT_S32: return ((int32_t *)f->data[0])[i * f->ch_layout.nb_channels + ch] / 2147483648.f; }
  return 0;
}
// Los picos se redondean en vez de tronar
static inline int16_t suave(float x) { float a = fabsf(x); if (a > .8f) { a = .8f + .2f * tanhf((a - .8f) / .2f); x = x < 0 ? -a : a; } return (int16_t)lrintf(x * 32767.f); }
static void junta(S *s) {
  AVFrame *f = s->f; int n = f->nb_samples, ch = f->ch_layout.nb_channels; if (s->rate && s->rate != f->sample_rate) s->have = 0; s->rate = f->sample_rate;
  if (s->have + n > s->room) { s->room = (s->have + n) * 2; s->pcm = realloc(s->pcm, s->room * 4); }
  float l[16], r[16]; if (ch > 16) ch = 16;
  for (int k = 0; k < ch; k++) { enum AVChannel c = av_channel_layout_channel_from_index(&f->ch_layout, k); l[k] = r[k] = 0;
    if (ch == 1) l[k] = r[k] = 1; else if (ch == 2) { l[k] = !k; r[k] = k; } else switch (c) {
      case AV_CHAN_FRONT_LEFT: l[k] = .7f; break; case AV_CHAN_FRONT_RIGHT: r[k] = .7f; break; case AV_CHAN_FRONT_CENTER: l[k] = r[k] = .62f; break; case AV_CHAN_LOW_FREQUENCY: l[k] = r[k] = .22f; break;
      case AV_CHAN_SIDE_LEFT: case AV_CHAN_BACK_LEFT: case AV_CHAN_WIDE_LEFT: case AV_CHAN_FRONT_LEFT_OF_CENTER: l[k] = .42f; break; case AV_CHAN_SIDE_RIGHT: case AV_CHAN_BACK_RIGHT: case AV_CHAN_WIDE_RIGHT: case AV_CHAN_FRONT_RIGHT_OF_CENTER: r[k] = .42f; break;
      case AV_CHAN_BACK_CENTER: l[k] = r[k] = .3f; break; case AV_CHAN_TOP_FRONT_LEFT: case AV_CHAN_TOP_BACK_LEFT: l[k] = .3f; break; case AV_CHAN_TOP_FRONT_RIGHT: case AV_CHAN_TOP_BACK_RIGHT: r[k] = .3f; break; default: break; } }
  for (int i = 0; i < n; i++) { float a = 0, b = 0; for (int k = 0; k < ch; k++) { float x = leer(f, k, i); a += x * l[k]; b += x * r[k]; } s->pcm[(s->have + i) * 2] = suave(a); s->pcm[(s->have + i) * 2 + 1] = suave(b); }
  s->have += n;
}
// Mete un cuadro del archivo; contesta cuántas muestras hay listas
API int mete(S *s, uint8_t *x, int n) {
  s->p->data = x; s->p->size = n; int e = avcodec_send_packet(s->c, s->p); while (e >= 0 && (e = avcodec_receive_frame(s->c, s->f)) >= 0) { junta(s); av_frame_unref(s->f); } return s->have;
}
typedef struct { uint8_t *p; uint32_t v; int k; } B;
static inline void pon(B *b, uint32_t v, int n) { while (n > 0) { int m = n > 16 ? 16 : n; b->v = b->v << m | (v >> (n - m) & ((1u << m) - 1)); b->k += m; n -= m; while (b->k >= 8) { *b->p++ = b->v >> (b->k - 8); b->k -= 8; } } }
static void canal(B *b, const int16_t *x, int n) {
  int32_t *e = malloc(n * 4); uint64_t sum = 0; for (int i = 2; i < n; i++) { e[i] = x[i * 2] - 2 * x[i * 2 - 2] + x[i * 2 - 4]; uint32_t u = e[i] << 1 ^ e[i] >> 31; sum += u; }
  int k = 0; if (n > 2) { uint64_t m = sum / (n - 2); while (k < 14 && (1u << k) < m) k++; if (k) k--; } uint64_t bits = 0; if (n > 2) for (int i = 2; i < n; i++) bits += ((uint32_t)(e[i] << 1 ^ e[i] >> 31) >> k) + 1 + k;
  if (n < 16 || bits > (uint64_t)n * 15) { pon(b, 2, 8); for (int i = 0; i < n; i++) pon(b, (uint16_t)x[i * 2], 16); }
  else { pon(b, 0x0a << 1, 8); pon(b, (uint16_t)x[0], 16); pon(b, (uint16_t)x[2], 16); pon(b, 0, 2); pon(b, 0, 4); pon(b, k, 4);
    for (int i = 2; i < n; i++) { uint32_t u = e[i] << 1 ^ e[i] >> 31, q = u >> k; while (q > 15) { pon(b, 0, 16); q -= 16; } pon(b, 1, q + 1); if (k) pon(b, u & ((1u << k) - 1), k); } }
  free(e);
}
// Saca n muestras, desde la i, como un cuadro de FLAC; at: en qué muestra de la película empieza
API int cuadro(S *s, int i, int n, double at) {
  uint8_t *o = s->out, *p = o; uint64_t t = (uint64_t)at; *p++ = 0xff; *p++ = 0xf9; *p++ = 0x70; *p++ = 0x18;
  if (t < 0x80) *p++ = t; else { int m = t < 0x800 ? 1 : t < 0x10000 ? 2 : t < 0x200000 ? 3 : t < 0x4000000 ? 4 : t < 0x80000000u ? 5 : 6; *p++ = (uint8_t)(0xff00 >> (m + 1)) | (uint8_t)(t >> (6 * m)); while (m--) *p++ = 0x80 | (t >> (6 * m) & 63); }
  *p++ = (n - 1) >> 8; *p++ = n - 1; uint8_t h = 0; for (uint8_t *q = o; q < p; q++) h = c8[h ^ *q]; *p++ = h;
  B b = { p, 0, 0 }; canal(&b, s->pcm + i * 2, n); canal(&b, s->pcm + i * 2 + 1, n); if (b.k) pon(&b, 0, 8 - b.k); p = b.p;
  uint16_t w = 0; for (uint8_t *q = o; q < p; q++) w = w << 8 ^ c16[w >> 8 ^ *q]; *p++ = w >> 8; *p++ = w; return p - o;
}
API uint8_t *salida(S *s) { return s->out; }
API void vacia(S *s) { s->have = 0; }
