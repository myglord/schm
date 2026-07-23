import type { Server } from 'node:http'
import { WebSocketServer } from 'ws'
import { URL } from 'node:url'
import { verifyAccessToken } from '../modules/auth/tokens.js'
import { hub } from './hub.js'
import { logger } from '../logger.js'

/**
 * Attach the live console WebSocket at `/realtime`. Clients authenticate by
 * passing their JWT access token as `?token=...`. Each socket then receives
 * that farm's vitals/alert/trend/device events (super_admins receive all).
 */
export function attachWebSocket(server: Server) {
  const wss = new WebSocketServer({ noServer: true })

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '', 'http://localhost')
    if (url.pathname !== '/realtime') {
      socket.destroy()
      return
    }
    const token = url.searchParams.get('token')
    if (!token) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
      socket.destroy()
      return
    }
    let claims
    try {
      claims = verifyAccessToken(token)
    } catch {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
      socket.destroy()
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      hub.add({ ws, farmId: claims!.farmId, isAdmin: claims!.role === 'super_admin' })
      ws.send(JSON.stringify({ type: 'hello', ts: Date.now() }))
      ws.on('close', () => hub.remove(ws))
      ws.on('error', () => hub.remove(ws))
    })
  })

  logger.info('WebSocket live hub attached at /realtime')
  return wss
}
