/* VP8 reference buffers belong to the page. Never expose a native address to JS.
 * Single-threaded decoding also works inside the renderer's syscall sandbox. */
#include "page.h"
#include <vpx/vp8dx.h>
#include <vpx/vpx_decoder.h>
#include <stdlib.h>

typedef struct {
  vpx_codec_ctx_t ctx;
  vpx_image_t *image;
  unsigned width, height;
} Video;

void release_video(Page *p, unsigned index) {
  if (index >= 4 || !p->video[index]) return;
  Video *v = p->video[index];
  vpx_codec_destroy(&v->ctx);
  free(v);
  p->video[index] = NULL;
}

/* Result packs the one-based slot and the dimensions. A nonzero slot with
 * zero dimensions represents a decoded but invisible reference frame. */
uint64_t cyv8_video(uint64_t page, uint64_t slot, const uint8_t *data, size_t len) {
  Page *p = (Page *)page;
  if (slot > 4) return 0;
  if (!len) {
    if (slot) release_video(p, slot - 1);
    return 0;
  }
  if (len < 3 || len > 16777216) return 0;
  if (!(data[0] & 1)) {
    vpx_codec_stream_info_t info = { .sz = sizeof info };
    if (vpx_codec_peek_stream_info(vpx_codec_vp8_dx(), data, (unsigned)len, &info) ||
        !info.is_kf || !info.w || !info.h || (uint64_t)info.w * info.h > 8388608) return 0;
    if (slot) release_video(p, slot - 1);
    else for (slot = 1; slot <= 4 && p->video[slot-1]; ++slot) {}
    if (slot > 4) return 0;
    Video *v = calloc(1, sizeof *v);
    if (!v) return 0;
    vpx_codec_dec_cfg_t cfg = { .threads = 1, .w = info.w, .h = info.h };
    if (vpx_codec_dec_init(&v->ctx, vpx_codec_vp8_dx(), &cfg, 0)) { free(v); return 0; }
    v->width = info.w; v->height = info.h;
    p->video[slot-1] = v;
  }
  if (!slot || !p->video[slot-1]) return 0;
  Video *v = p->video[slot-1];
  if (vpx_codec_decode(&v->ctx, data, (unsigned)len, NULL, 0)) goto bad;
  vpx_codec_iter_t it = NULL;
  v->image = vpx_codec_get_frame(&v->ctx, &it);
  if (!v->image) return slot << 32;
  if (v->image->fmt != VPX_IMG_FMT_I420 || v->image->d_w != v->width ||
      v->image->d_h != v->height) goto bad;
  return (slot << 32) | (v->height << 16) | v->width;
bad:
  release_video(p, slot - 1);
  return 0;
}

static unsigned clip(int value) { return value < 0 ? 0 : value > 255 ? 255 : value; }

bool cyv8_video_pixels(uint64_t page, uint64_t slot, uint32_t *out, size_t pixels) {
  Page *p = (Page *)page;
  if (!slot || slot > 4) return false;
  Video *v = p->video[slot-1];
  if (!v || !v->image || pixels != (size_t)v->width * v->height) return false;
  vpx_image_t *pic = v->image;
  for (unsigned j = 0; j < v->height; ++j) {
    const uint8_t *y = pic->planes[0] + (ptrdiff_t)j * pic->stride[0];
    const uint8_t *u = pic->planes[1] + (ptrdiff_t)(j/2) * pic->stride[1];
    const uint8_t *b = pic->planes[2] + (ptrdiff_t)(j/2) * pic->stride[2];
    for (unsigned i = 0; i < v->width; ++i) {
      int yy = 298 * (y[i]-16) + 128, cb = u[i/2]-128, cr = b[i/2]-128;
      *out++ = 0xff000000 | clip((yy+409*cr)>>8)<<16 |
               clip((yy-100*cb-208*cr)>>8)<<8 | clip((yy+516*cb)>>8);
    }
  }
  v->image = NULL;
  return true;
}
