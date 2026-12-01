/**
 * The visitor's IP address, read only from X-Real-IP: nginx sets it to the connecting
 * address and replaces any copy the visitor sends (deploy/poetio-proxy.conf).
 */
export function clientIp(request: Request) {
  return (request.headers.get('x-real-ip') ?? '').trim();
}
