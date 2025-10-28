/**
 * Authentication Middleware
 * 
 * Middleware for authenticating requests via session cookies or headers.
 */

import { FastifyRequest, FastifyReply } from 'fastify';
import { Socket } from 'socket.io';
import { authService } from '../services/auth.service';
import { logger, LogTag } from './logger';

/**
 * Extract session ID from request
 */
function getSessionIdFromRequest(request: FastifyRequest): string | null {
  // Try cookies first
  const cookie = request.cookies?.sessionId || request.cookies?.session_id;
  if (cookie) {
    return cookie;
  }
  
  // Try Authorization header
  const authHeader = request.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }
  
  // Try session header
  return request.headers['x-session-id'] as string || null;
}

/**
 * REST API authentication middleware
 */
export async function authenticateRequest(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<string | null> {
  const sessionId = getSessionIdFromRequest(request);
  
  if (!sessionId) {
    return null;
  }
  
  const uid = await authService.validateSession(sessionId);
  
  if (!uid) {
    return null;
  }
  
  // Attach user info to request
  (request as any).uid = uid;
  
  return uid;
}

/**
 * Socket.IO authentication middleware
 */
export async function authenticateSocket(socket: Socket): Promise<string | null> {
  const sessionId = socket.handshake.query?.sessionId as string ||
                    socket.handshake.headers?.['x-session-id'] as string ||
                    socket.handshake.auth?.sessionId as string;
  
  if (!sessionId) {
    return null;
  }
  
  const uid = await authService.validateSession(sessionId);
  
  if (uid) {
    socket.data.uid = uid;
    socket.data.authenticated = true;
  }
  
  return uid;
}

/**
 * Optional authentication (doesn't fail if no auth)
 */
export async function optionalAuthenticate(socket: Socket): Promise<void> {
  // Get UID from query parameters (for testing with URL params)
  const uidFromQuery = socket.handshake.query?.uid as string;
  const sessionId = socket.handshake.query?.sessionId as string;
  
  // If UID provided in query, use it directly (for multi-user testing)
  if (uidFromQuery) {
    socket.data.uid = uidFromQuery;
    socket.data.authenticated = false; // Not authenticated via session
    logger.debug(LogTag.AUTH, { uid: uidFromQuery }, 'Using UID from query');
    return;
  }
  
  // Otherwise, try to authenticate via session
  if (sessionId) {
    const uid = await authService.validateSession(sessionId);
    if (uid) {
      socket.data.uid = uid;
      socket.data.authenticated = true;
    } else {
      socket.data.uid = null;
      socket.data.authenticated = false;
    }
  } else {
    socket.data.uid = null;
    socket.data.authenticated = false;
  }
}

