/**
 * Authentication Routes
 * 
 * User registration and login endpoints.
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { authService } from '../services/auth.service';
import { successResponse, errorResponse } from '../utils/response';
import { authenticateRequest } from '../utils/auth';
import { logger, LogTag } from '../utils/logger';

interface RegisterRequest {
  name: string;
  email?: string;
}

interface LoginRequest {
  uid: string;
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  
  /**
   * Register new user
   * POST /api/v1/auth/register
   */
  app.post('/api/v1/auth/register', async (request: FastifyRequest<{ Body: RegisterRequest }>, reply) => {
    const { name, email } = request.body;
    
    if (!name || name.trim().length === 0) {
      return errorResponse(reply, 'Invalid name', 'VALIDATION_ERROR', 400);
    }
    
    try {
      const { uid, balance } = await authService.register(name, email);
      
      // Create session
      const sessionId = await authService.createSession(uid);
      
      // Set session cookie
      reply.setCookie('sessionId', sessionId, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 86400000 // 24 hours
      });
      
      return successResponse(reply, {
        uid,
        balance,
        sessionId
      }, 'User registered successfully');
      
    } catch (error) {
      logger.error(LogTag.ERROR, { error: error instanceof Error ? error.message : 'Unknown' }, 'Registration error');
      return errorResponse(
        reply,
        error instanceof Error ? error.message : 'Failed to register user',
        'REGISTRATION_ERROR',
        500
      );
    }
  });
  
  /**
   * Login (re-authenticate existing user)
   * POST /api/v1/auth/login
   */
  app.post('/api/v1/auth/login', async (request: FastifyRequest<{ Body: LoginRequest }>, reply) => {
    const { uid } = request.body;
    
    if (!uid) {
      return errorResponse(reply, 'UID required', 'VALIDATION_ERROR', 400);
    }
    
    try {
      // Check if user exists
      const user = await authService.getUserByUid(uid);
      
      if (!user) {
        return errorResponse(reply, 'User not found', 'USER_NOT_FOUND', 404);
      }
      
      // Create session
      const sessionId = await authService.createSession(uid);
      
      // Set session cookie
      reply.setCookie('sessionId', sessionId, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 86400000
      });
      
      return successResponse(reply, {
        uid: user.uid,
        name: user.name,
        balance: user.balance,
        sessionId
      }, 'Login successful');
      
    } catch (error) {
      logger.error(LogTag.ERROR, { error: error instanceof Error ? error.message : 'Unknown' }, 'Login error');
      return errorResponse(
        reply,
        error instanceof Error ? error.message : 'Failed to login',
        'LOGIN_ERROR',
        500
      );
    }
  });
  
  /**
   * Get current user info
   * GET /api/v1/auth/me
   */
  app.get('/api/v1/auth/me', async (request: FastifyRequest, reply) => {
    const uid = (request as any).uid;
    
    if (!uid) {
      return errorResponse(reply, 'Not authenticated', 'UNAUTHORIZED', 401);
    }
    
    try {
      const user = await authService.getUserByUid(uid);
      
      if (!user) {
        return errorResponse(reply, 'User not found', 'USER_NOT_FOUND', 404);
      }
      
      return successResponse(reply, {
        uid: user.uid,
        name: user.name,
        balance: user.balance,
        total_wagered: user.total_wagered,
        total_won: user.total_won,
        net_profit: user.net_profit
      }, 'User info retrieved');
      
    } catch (error) {
      logger.error(LogTag.ERROR, { error: error instanceof Error ? error.message : 'Unknown' }, 'Get user info error');
      return errorResponse(
        reply,
        error instanceof Error ? error.message : 'Failed to get user info',
        'SERVER_ERROR',
        500
      );
    }
  });
  
  /**
   * Logout
   * POST /api/v1/auth/logout
   */
  app.post('/api/v1/auth/logout', async (request: FastifyRequest, reply) => {
    const sessionId = (request as any).sessionId || 
                      request.cookies?.sessionId || 
                      request.cookies?.session_id;
    
    if (sessionId) {
      await authService.logout(sessionId);
    }
    
    // Clear cookie
    reply.clearCookie('sessionId');
    
    return successResponse(reply, {}, 'Logout successful');
  });
}

