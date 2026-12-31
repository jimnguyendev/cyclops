/* In-process, opt-in report transport. Load the system library before the
 * sandbox, then use only the verified origin and the IP chosen by Network.
 * No environment proxy, credentials in argv, redirects, cookies or retries. */
#include <curl/curl.h>
#include <dlfcn.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <arpa/inet.h>

typedef struct { unsigned char *data; size_t used, cap, limit; } Buffer;
static struct {
  CURL *(*init)(void);
  CURLcode (*option)(CURL *, CURLoption, ...);
  CURLcode (*perform)(CURL *);
  CURLcode (*info)(CURL *, CURLINFO, ...);
  void (*cleanup)(CURL *);
  struct curl_slist *(*append)(struct curl_slist *, const char *);
  void (*release)(struct curl_slist *);
  struct curl_blob cert, key, roots;
  bool quic;
  char server[256];
  unsigned port;
} client;
static _Thread_local Buffer head, body;

static size_t receive(char *src, size_t size, size_t count, void *opaque) {
  Buffer *buf = opaque;
  if (!size || count > (buf->limit - buf->used) / size) return 0;
  size_t n = size * count;
  if (buf->used+n > buf->cap) {
    size_t cap = 2*(buf->used+n);
    if (cap > buf->limit) cap = buf->limit;
    void *p = realloc(buf->data, cap);
    if (!p) return 0;
    buf->data = p;
    buf->cap = cap;
  }
  memcpy(buf->data+buf->used, src, n);
  buf->used += n;
  return n;
}

static bool copy_blob(struct curl_blob *dst, const void *bytes, size_t len) {
  if (!len) return true;
  if (len > 4*1024*1024 || !(dst->data = malloc(len))) return false;
  memcpy(dst->data, bytes, len);
  dst->len = len;
  dst->flags = CURL_BLOB_NOCOPY;
  return true;
}

/* Configured exactly once, before fetch starts any workers. */
bool cy_report_config(const char *host, size_t len, uint64_t port, bool quic,
                      const void *cert, size_t clen, const void *key, size_t klen,
                      const void *ca, size_t alen) {
  if (client.server[0] || !len || len >= sizeof client.server || !port || port > 65535 ||
      !!clen != !!klen || (!clen && !quic)) return false;
  for (size_t i = 0; i < len; ++i)
    if (!(host[i] >= 'a' && host[i] <= 'z') && !(host[i] >= '0' && host[i] <= '9') &&
        host[i] != '-' && host[i] != '.') return false;
#ifdef __APPLE__
  const char *path = "/opt/homebrew/opt/curl/lib/libcurl.4.dylib";
#else
  const char *path = "libcurl.so.4";
#endif
  void *lib = dlopen(path, RTLD_LOCAL | RTLD_NOW);
  if (!lib) return false;
#define LOAD(member,symbol) if (!(client.member = dlsym(lib, #symbol))) return false
  LOAD(init,curl_easy_init);
  LOAD(option,curl_easy_setopt);
  LOAD(perform,curl_easy_perform);
  LOAD(info,curl_easy_getinfo);
  LOAD(cleanup,curl_easy_cleanup);
  LOAD(append,curl_slist_append);
  LOAD(release,curl_slist_free_all);
#undef LOAD
  CURLcode (*start)(long) = dlsym(lib, "curl_global_init");
  curl_version_info_data *(*version)(CURLversion) = dlsym(lib, "curl_version_info");
  if (!start || !version || start(CURL_GLOBAL_DEFAULT) != CURLE_OK) return false;
  curl_version_info_data *v = version(CURLVERSION_FIRST);
  if (!v || v->version_num < 0x074d00 || !v->ssl_version ||
      strncmp(v->ssl_version,"OpenSSL/",8) ||
      (quic && (v->version_num < 0x075800 || !(v->features & CURL_VERSION_HTTP3)))) return false;
  memcpy(client.server, host, len);
  client.port = (unsigned)port;
  client.quic = quic;
  return copy_blob(&client.cert,cert,clen) && copy_blob(&client.key,key,klen) &&
         copy_blob(&client.roots,ca,alen);
}

static void clear_response(void) {
  free(head.data); free(body.data);
  head = (Buffer){ .limit = 65536 };
  body = (Buffer){ .limit = 16777216 };
}

/* The URL authority only ever comes from the command line. Reject a
 * different peer address in the socket callback, even for numeric hosts. */
static curl_socket_t pinned(void *data, curlsocktype purpose, struct curl_sockaddr *a) {
  const struct sockaddr_in *peer = (const struct sockaddr_in *)&a->addr;
  if (purpose != CURLSOCKTYPE_IPCXN || a->family != AF_INET ||
      a->addrlen < sizeof *peer || ntohl(peer->sin_addr.s_addr) != *(uint32_t *)data ||
      ntohs(peer->sin_port) != client.port) return CURL_SOCKET_BAD;
  return socket(a->family,a->socktype,a->protocol);
}

uint64_t cy_report_read(uint32_t ip, const char *path, size_t len, uint64_t timeout) {
  clear_response();
  if (!client.server[0] || !len || path[0] != '/' || len > 65535 || memchr(path,0,len) ||
      memchr(path,'\\',len) || memchr(path,'#',len)) return 0;
  char resolve[320], *url = malloc(len+320);
  if (!url) return 0;
  snprintf(resolve,sizeof resolve,"%s:%u:%u.%u.%u.%u",client.server,client.port,
           ip>>24,ip>>16&255,ip>>8&255,ip&255);
  snprintf(url,len+320,"https://%s:%u%.*s",client.server,client.port,(int)len,path);
  struct curl_slist *addresses = client.append(NULL,resolve);
  CURL *c = client.init();
  long status = 0, version = 0;
  uint64_t result = 0;
  if (!addresses || !c) goto done;
#define SET(k,v) if (client.option(c, CURLOPT_##k, v) != CURLE_OK) goto done
  SET(URL,url);
  SET(PROXY,"");
  SET(RESOLVE,addresses);
  SET(OPENSOCKETFUNCTION,pinned);
  SET(OPENSOCKETDATA,&ip);
  SET(IPRESOLVE,(long)CURL_IPRESOLVE_V4);
  SET(NOSIGNAL,1L);
  SET(PATH_AS_IS,1L);
  SET(TIMEOUT_MS,(long)(timeout && timeout < 30000 ? timeout : 30000));
  SET(FOLLOWLOCATION,0L);
  SET(SSL_VERIFYPEER,1L);
  SET(SSL_VERIFYHOST,2L);
  SET(HTTP_VERSION,client.quic ? 31L /* CURL_HTTP_VERSION_3ONLY */ : (long)CURL_HTTP_VERSION_1_1);
  if (client.roots.len) {
    SET(CAPATH,(const char *)NULL);
    SET(CAINFO_BLOB,&client.roots);
  }
  if (client.cert.len) {
    SET(SSLCERT_BLOB,&client.cert);
    SET(SSLKEY_BLOB,&client.key);
  }
  SET(WRITEFUNCTION,receive); SET(WRITEDATA,&body);
  SET(HEADERFUNCTION,receive); SET(HEADERDATA,&head);
  if (client.perform(c) || client.info(c,CURLINFO_RESPONSE_CODE,&status) ||
      client.info(c,CURLINFO_HTTP_VERSION,&version) || status < 200 || status >= 300 ||
      (client.quic && version != CURL_HTTP_VERSION_3) || !head.used) goto done;
  result = ((uint64_t)status<<48) | ((uint64_t)head.used<<28) | body.used;
done:
  if (c) client.cleanup(c);
  if (addresses) client.release(addresses);
  free(url);
  if (!result) clear_response();
  return result;
}

bool cy_report_take(void *headers, size_t h, void *bytes, size_t b) {
  bool ok = h == head.used && b == body.used && h;
  if (ok) {
    memcpy(headers,head.data,h);
    if (b) memcpy(bytes,body.data,b);
  }
  clear_response();
  return ok;
}
