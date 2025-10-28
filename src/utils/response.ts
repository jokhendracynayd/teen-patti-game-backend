/**
 * Standard API Response Utilities
 * 
 * Provides consistent response formatting across all API endpoints.
 * Ensures all responses follow the same structure for both success and error cases.
 */

import { FastifyReply, FastifyRequest } from 'fastify';

// ============================================================================
// Response Types
// ============================================================================

export interface SuccessResponse<T = any> {
  success: true;
  data: T;
  message?: string;
  timestamp: string;
}

export interface ErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: any;
  };
  timestamp: string;
}

export interface PaginatedResponse<T = any> extends SuccessResponse<T[]> {
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

// ============================================================================
// Success Response Helpers
// ============================================================================

/**
 * Send success response with data
 */
export function successResponse<T>(
  reply: FastifyReply,
  data: T,
  message?: string,
  statusCode: number = 200
): FastifyReply {
  const response: SuccessResponse<T> = {
    success: true,
    data,
    message,
    timestamp: new Date().toISOString(),
  };

  return reply.status(statusCode).send(response);
}

/**
 * Send created response (201)
 */
export function createdResponse<T>(
  reply: FastifyReply,
  data: T,
  message: string = 'Resource created successfully'
): FastifyReply {
  return successResponse(reply, data, message, 201);
}

/**
 * Send paginated response
 */
export function paginatedResponse<T>(
  reply: FastifyReply,
  data: T[],
  page: number,
  limit: number,
  total: number,
  message?: string
): FastifyReply {
  const totalPages = Math.ceil(total / limit);

  const response: PaginatedResponse<T> = {
    success: true,
    data,
    message,
    timestamp: new Date().toISOString(),
    pagination: {
      page,
      limit,
      total,
      totalPages,
    },
  };

  return reply.status(200).send(response);
}

/**
 * Send no content response (204)
 */
export function noContentResponse(reply: FastifyReply): FastifyReply {
  return reply.status(204).send();
}

// ============================================================================
// Error Response Helpers
// ============================================================================

/**
 * Send error response
 */
export function errorResponse(
  reply: FastifyReply,
  errorCode: string,
  errorMessage: string,
  statusCode: number = 400,
  details?: any
): FastifyReply {
  const response: ErrorResponse = {
    success: false,
    error: {
      code: errorCode,
      message: errorMessage,
      details,
    },
    timestamp: new Date().toISOString(),
  };

  return reply.status(statusCode).send(response);
}

/**
 * Send bad request response (400)
 */
export function badRequestResponse(
  reply: FastifyReply,
  message: string,
  details?: any
): FastifyReply {
  return errorResponse(reply, 'BAD_REQUEST', message, 400, details);
}

/**
 * Send unauthorized response (401)
 */
export function unauthorizedResponse(
  reply: FastifyReply,
  message: string = 'Unauthorized'
): FastifyReply {
  return errorResponse(reply, 'UNAUTHORIZED', message, 401);
}

/**
 * Send forbidden response (403)
 */
export function forbiddenResponse(
  reply: FastifyReply,
  message: string = 'Forbidden'
): FastifyReply {
  return errorResponse(reply, 'FORBIDDEN', message, 403);
}

/**
 * Send not found response (404)
 */
export function notFoundResponse(
  reply: FastifyReply,
  message: string = 'Resource not found'
): FastifyReply {
  return errorResponse(reply, 'NOT_FOUND', message, 404);
}

/**
 * Send conflict response (409)
 */
export function conflictResponse(
  reply: FastifyReply,
  message: string = 'Resource conflict'
): FastifyReply {
  return errorResponse(reply, 'CONFLICT', message, 409);
}

/**
 * Send unprocessable entity response (422)
 */
export function unprocessableEntityResponse(
  reply: FastifyReply,
  message: string,
  details?: any
): FastifyReply {
  return errorResponse(reply, 'UNPROCESSABLE_ENTITY', message, 422, details);
}

/**
 * Send too many requests response (429)
 */
export function tooManyRequestsResponse(
  reply: FastifyReply,
  message: string = 'Too many requests'
): FastifyReply {
  return errorResponse(reply, 'TOO_MANY_REQUESTS', message, 429);
}

/**
 * Send internal server error response (500)
 */
export function internalServerErrorResponse(
  reply: FastifyReply,
  message: string = 'Internal server error',
  details?: any
): FastifyReply {
  return errorResponse(reply, 'INTERNAL_SERVER_ERROR', message, 500, details);
}

/**
 * Send service unavailable response (503)
 */
export function serviceUnavailableResponse(
  reply: FastifyReply,
  message: string = 'Service unavailable',
  details?: any
): FastifyReply {
  return errorResponse(reply, 'SERVICE_UNAVAILABLE', message, 503, details);
}

// ============================================================================
// Common Error Codes
// ============================================================================

export enum ErrorCode {
  // Client Errors (400-499)
  BAD_REQUEST = 'BAD_REQUEST',
  UNAUTHORIZED = 'UNAUTHORIZED',
  FORBIDDEN = 'FORBIDDEN',
  NOT_FOUND = 'NOT_FOUND',
  METHOD_NOT_ALLOWED = 'METHOD_NOT_ALLOWED',
  CONFLICT = 'CONFLICT',
  UNPROCESSABLE_ENTITY = 'UNPROCESSABLE_ENTITY',
  TOO_MANY_REQUESTS = 'TOO_MANY_REQUESTS',

  // Server Errors (500+)
  INTERNAL_SERVER_ERROR = 'INTERNAL_SERVER_ERROR',
  SERVICE_UNAVAILABLE = 'SERVICE_UNAVAILABLE',

  // Custom Errors
  INVALID_BET = 'INVALID_BET',
  INSUFFICIENT_BALANCE = 'INSUFFICIENT_BALANCE',
  GAME_NOT_FOUND = 'GAME_NOT_FOUND',
  INVALID_GAME_STATE = 'INVALID_GAME_STATE',
  SESSION_EXPIRED = 'SESSION_EXPIRED',
}

// ============================================================================
// Error Handler Middleware
// ============================================================================

/**
 * Global error handler
 */
export function errorHandler(error: any, request: FastifyRequest, reply: FastifyReply) {
  // Log the error
  request.log.error({ error }, 'Unhandled error');

  // Check if error is a Fastify error
  if (error.validation) {
    return errorResponse(
      reply,
      ErrorCode.BAD_REQUEST,
      'Validation error',
      400,
      error.validation
    );
  }

  // Check error status code
  const statusCode = error.statusCode || 500;
  const code = error.code || ErrorCode.INTERNAL_SERVER_ERROR;
  const message = error.message || 'Internal server error';

  // Don't expose internal errors in production
  const details = process.env.NODE_ENV === 'development' ? error.stack : undefined;

  return errorResponse(reply, code, message, statusCode, details);
}

// ============================================================================
// Response Schema/JSON Schema
// ============================================================================

export const successResponseSchema = {
  type: 'object',
  properties: {
    success: { type: 'boolean' },
    data: {},
    message: { type: 'string' },
    timestamp: { type: 'string' },
  },
  required: ['success', 'data', 'timestamp'],
};

export const errorResponseSchema = {
  type: 'object',
  properties: {
    success: { type: 'boolean' },
    error: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
        details: {},
      },
      required: ['code', 'message'],
    },
    timestamp: { type: 'string' },
  },
  required: ['success', 'error', 'timestamp'],
};

