import type { WebSocket } from 'ws'

/**
 * In-memory pub/sub hub for live console clients. Each connected socket is
 * tagged with the farm it may observe; events are fanned out per-farm.
 */
export type LiveEvent =
  | { type: 'vitals'; farmId: string; animalId: string; risk: number; band: string; vitals: unknown }
  | { type: 'alert'; farmId: string; alert: unknown }
  | { type: 'notification'; farmId: string; notification: unknown }
  | { type: 'trend'; farmId: string; point: unknown }
  | { type: 'device'; farmId: string; deviceId: string; status: string; battery: number }
  | { type: 'gateway'; farmId: string; gatewayId: string; status: string; queued: number }
  | { type: 'hello'; ts: number }

type Client = { ws: WebSocket; farmId: string; isAdmin: boolean }

class Hub {
  private clients = new Set<Client>()

  add(client: Client) {
    this.clients.add(client)
  }
  remove(ws: WebSocket) {
    for (const c of this.clients) if (c.ws === ws) this.clients.delete(c)
  }
  get size() {
    return this.clients.size
  }

  /** Broadcast to every client observing `farmId` (super_admins see all farms). */
  publish(farmId: string, event: LiveEvent) {
    const payload = JSON.stringify(event)
    for (const c of this.clients) {
      if (c.farmId === farmId || c.isAdmin) {
        if (c.ws.readyState === c.ws.OPEN) c.ws.send(payload)
      }
    }
  }
}

export const hub = new Hub()
