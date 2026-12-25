/* The addresses of this machine, each with the bits that its whole network has in common.
 *
 * At home and in an office every device has an IPv6 address that the whole world could reach, if only
 * the router let it, so nothing in the address says that it is a neighbour. For IPv4 the neighbours in
 * a public block are strangers in the same data centre, so there only the machine itself counts.
 * `src/net/addresses.blood` knows the blocks that are private everywhere. */
#include <ifaddrs.h>
#include <netinet/in.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/types.h>

/* Writes 32 bytes for each: the address, and a mask. An old address is written as a new one. */
size_t cy_interfaces(uint8_t *out, size_t room) {
  struct ifaddrs *all; size_t n = 0;
  if (getifaddrs(&all)) return 0;
  for (struct ifaddrs *one = all; one && n + 32 <= room; one = one->ifa_next) {
    if (!one->ifa_addr) continue;
    uint8_t *at = out + n;
    if (one->ifa_addr->sa_family == AF_INET) {
      memset(at, 0, 10); memset(at + 10, 0xff, 2); memcpy(at + 12, &((struct sockaddr_in *)one->ifa_addr)->sin_addr, 4); memset(at + 16, 0xff, 16);
    } else if (one->ifa_addr->sa_family == AF_INET6) {
      memcpy(at, &((struct sockaddr_in6 *)one->ifa_addr)->sin6_addr, 16);
      if (one->ifa_netmask) memcpy(at + 16, &((struct sockaddr_in6 *)one->ifa_netmask)->sin6_addr, 16); else memset(at + 16, 0xff, 16);
    } else continue;
    n += 32;
  }
  freeifaddrs(all);
  return n;
}
