import { isIP } from "node:net";
import { headers } from "next/headers";

export async function getRequestAuditContext() {
  const requestHeaders = await headers();
  const forwardedIp = requestHeaders.get("x-real-ip")?.trim() ?? "";
  const userAgent = requestHeaders.get("user-agent")?.replace(/[\r\n]/g, " ").slice(0, 512) ?? "";

  return {
    ipAddress: isIP(forwardedIp) ? forwardedIp : null,
    userAgent: userAgent || null,
  };
}
