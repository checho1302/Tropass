import { ALL_V1_SCOPES } from './permissions.ts';
import { WEBHOOK_EVENT_CATALOG } from './webhooks.ts';

export function buildOpenApiSpec(serverUrl: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'TroPass Colombia — API REST Independiente',
      version: '1.0.0',
      description:
        'Backend independiente de TroPass para gestión de usuarios, vehículos, credenciales virtuales, billetera y saldos, recargas, transacciones, peajes de Colombia, notificaciones, auditoría, webhooks firmados (HMAC-SHA256) e integración desacoplada vía API con No Me Lavo sin compartir bases de datos.',
      contact: {
        name: 'TroPass Platform Engineering',
      },
    },
    servers: [
      {
        url: `${serverUrl.replace(/\/+$/, '')}/api/v1`,
        description: 'TroPass REST API v1',
      },
    ],
    tags: [
      { name: 'Auth', description: 'Intercambio y verificación de JWT HS256 y Firebase ID Tokens' },
      { name: 'Users', description: 'Perfiles de titulares y control RBAC' },
      { name: 'Vehicles', description: 'Registro vehicular con placas de Colombia y límites' },
      { name: 'Credentials', description: 'Motor de credenciales virtuales TroPass, TAG RFID y ALPR' },
      { name: 'Balances', description: 'Consulta de saldo disponible y configuración de autopago' },
      { name: 'Recharges', description: 'Recargas idempotentes de billetera' },
      { name: 'Transactions', description: 'Historial contable y movimientos' },
      { name: 'Tolls', description: 'Catálogo de peajes de Colombia y cobro electrónico atómico' },
      { name: 'Notifications', description: 'Centro persistente de alertas y comprobantes' },
      { name: 'ApiKeys', description: 'Claves API empresariales con hash SHA-256 y permisos granulares' },
      { name: 'Webhooks', description: 'Suscripciones HTTPS con firma HMAC-SHA256 y trazabilidad' },
      { name: 'Audit', description: 'Registros inmutables de auditoría' },
      {
        name: 'Partner: No Me Lavo',
        description:
          'Capa de integración desacoplada para No Me Lavo mediante tokens de referencia opacos, claves API con scopes mínimos y eventos firmados (cero acceso compartido a bases de datos).',
      },
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description:
            'Acepta un JWT firmado por TroPass (/api/v1/auth/token) o un Firebase ID Token verificado criptográficamente.',
        },
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description:
            'Clave API empresarial o de socio (ej. tp_ent_... o tp_nml_...) validada mediante hash SHA-256 y permisos por scope.',
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          properties: {
            error: { type: 'string' },
            message: { type: 'string' },
          },
          required: ['error', 'message'],
        },
        ScopeEnum: {
          type: 'string',
          enum: [...ALL_V1_SCOPES],
        },
        WebhookEventEnum: {
          type: 'string',
          enum: [...WEBHOOK_EVENT_CATALOG],
        },
        VehicleInput: {
          type: 'object',
          required: ['plate', 'brand', 'model'],
          properties: {
            plate: { type: 'string', example: 'KLM482' },
            brand: { type: 'string', example: 'Mazda' },
            model: { type: 'string', example: 'CX-30' },
            year: { type: 'integer', example: 2025 },
            color: { type: 'string', example: 'Gris Polimetal' },
            category: { type: 'string', enum: ['I', 'II', 'III', 'IV', 'V'], default: 'I' },
            serviceType: { type: 'string', enum: ['particular', 'publico', 'empresarial'] },
            dailyLimitCop: { type: 'integer', minimum: 0 },
            monthlyLimitCop: { type: 'integer', minimum: 0 },
          },
        },
        RechargeInput: {
          type: 'object',
          required: ['amountCop', 'method'],
          properties: {
            amountCop: { type: 'integer', minimum: 10000, maximum: 5000000, example: 100000 },
            method: { type: 'string', enum: ['PSE', 'CARD', 'NEQUI', 'ONEPAY', 'CORPORATE_TRANSFER'] },
            provider: { type: 'string', example: 'ONEPAY' },
            idempotencyKey: { type: 'string', example: 'rec-2026-0001' },
          },
        },
        TollChargeInput: {
          type: 'object',
          required: ['vehicleId', 'stationCode'],
          properties: {
            vehicleId: { type: 'integer' },
            stationCode: { type: 'string', example: 'PEA-CUN-ANDES' },
            channel: { type: 'string', enum: ['API_V1', 'RFID', 'IPREV', 'PARTNER_API'], default: 'API_V1' },
            idempotencyKey: { type: 'string', example: 'toll-pass-9981' },
          },
        },
        NoMeLavoLinkInput: {
          type: 'object',
          required: ['externalCustomerRef', 'plate'],
          properties: {
            externalCustomerRef: { type: 'string', example: 'nml_cust_88421' },
            externalVehicleRef: { type: 'string', example: 'nml_veh_1920' },
            plate: { type: 'string', example: 'KLM482' },
            consentScopes: {
              type: 'array',
              items: { type: 'string' },
              example: ['mobility.status', 'wash.benefits'],
            },
          },
        },
        NoMeLavoEventInput: {
          type: 'object',
          required: ['eventId', 'eventType', 'externalCustomerRef'],
          properties: {
            eventId: { type: 'string', example: 'nml_evt_00129' },
            eventType: {
              type: 'string',
              enum: ['wash.completed', 'membership.synced', 'loyalty.credit_awarded'],
            },
            externalCustomerRef: { type: 'string', example: 'nml_cust_88421' },
            plate: { type: 'string', example: 'KLM482' },
            benefitCreditCop: { type: 'integer', minimum: 0, maximum: 200000, example: 5000 },
            note: { type: 'string', example: 'Lavado premium completado en sede Norte' },
          },
        },
      },
    },
    security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
    paths: {
      '/openapi.json': {
        get: {
          tags: ['Auth'],
          summary: 'Obtener especificación OpenAPI 3.1.0',
          security: [],
          responses: { '200': { description: 'Documento OpenAPI JSON' } },
        },
      },
      '/auth/token': {
        post: {
          tags: ['Auth'],
          summary: 'Emitir JWT HS256 de TroPass a partir de sesión autenticada',
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ttlSeconds: { type: 'integer', minimum: 300, maximum: 86400, default: 3600 },
                    scopes: { type: 'array', items: { $ref: '#/components/schemas/ScopeEnum' } },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'JWT firmado emitido con fecha de expiración y permisos activos' },
            '401': { description: 'No autorizado' },
          },
        },
      },
      '/auth/me': {
        get: {
          tags: ['Auth'],
          summary: 'Inspeccionar identidad autenticada, rol y scopes activos',
          responses: { '200': { description: 'Contexto de autenticación activo' } },
        },
      },
      '/users/me': {
        get: {
          tags: ['Users'],
          summary: 'Consultar perfil del usuario autenticado',
          responses: { '200': { description: 'Perfil persistido en PostgreSQL' } },
        },
        patch: {
          tags: ['Users'],
          summary: 'Actualizar perfil y reglas de recarga automática',
          responses: { '200': { description: 'Perfil actualizado' } },
        },
      },
      '/users': {
        get: {
          tags: ['Users'],
          summary: 'Listar usuarios registrados (requiere permiso users:admin)',
          responses: {
            '200': { description: 'Listado de usuarios' },
            '403': { description: 'Requiere rol administrador' },
          },
        },
      },
      '/vehicles': {
        get: {
          tags: ['Vehicles'],
          summary: 'Listar vehículos del usuario',
          responses: { '200': { description: 'Listado de vehículos y credenciales asociadas' } },
        },
        post: {
          tags: ['Vehicles'],
          summary: 'Registrar vehículo y generar su credencial virtual TroPass',
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/VehicleInput' } },
            },
          },
          responses: { '201': { description: 'Vehículo y credencial creados' } },
        },
      },
      '/vehicles/{id}': {
        patch: {
          tags: ['Vehicles'],
          summary: 'Actualizar estado o límites de gasto de un vehículo',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { '200': { description: 'Vehículo actualizado' } },
        },
        delete: {
          tags: ['Vehicles'],
          summary: 'Eliminar vehículo del titular',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { '200': { description: 'Vehículo eliminado' } },
        },
      },
      '/credentials': {
        get: {
          tags: ['Credentials'],
          summary: 'Listar credenciales virtuales TroPass',
          responses: { '200': { description: 'Credenciales del titular' } },
        },
        post: {
          tags: ['Credentials'],
          summary: 'Emitir credencial virtual para un vehículo existente',
          responses: { '201': { description: 'Credencial creada' } },
        },
      },
      '/credentials/{id}': {
        patch: {
          tags: ['Credentials'],
          summary: 'Suspender, reactivar, solicitar TAG físico o habilitar ALPR en una credencial',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { '200': { description: 'Credencial actualizada' } },
        },
      },
      '/balances': {
        get: {
          tags: ['Balances'],
          summary: 'Consultar saldo actual en COP y resumen de movimientos',
          responses: { '200': { description: 'Saldo y configuración de billetera' } },
        },
      },
      '/recharges': {
        get: {
          tags: ['Recharges'],
          summary: 'Listar recargas del titular',
          responses: { '200': { description: 'Historial de recargas' } },
        },
        post: {
          tags: ['Recharges'],
          summary: 'Registrar recarga atómica con protección contra duplicados',
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/RechargeInput' } },
            },
          },
          responses: { '201': { description: 'Recarga acreditada' } },
        },
      },
      '/transactions': {
        get: {
          tags: ['Transactions'],
          summary: 'Consultar historial de transacciones',
          responses: { '200': { description: 'Movimientos contables' } },
        },
      },
      '/tolls': {
        get: {
          tags: ['Tolls'],
          summary: 'Listar estaciones de peaje de Colombia y tarifas por categoría',
          responses: { '200': { description: 'Catálogo de peajes' } },
        },
      },
      '/tolls/charge': {
        post: {
          tags: ['Tolls'],
          summary: 'Procesar cobro electrónico de peaje con validación de credencial y saldo',
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/TollChargeInput' } },
            },
          },
          responses: {
            '201': { description: 'Peaje cobrado y registrado' },
            '402': { description: 'Saldo insuficiente' },
          },
        },
      },
      '/notifications': {
        get: {
          tags: ['Notifications'],
          summary: 'Listar notificaciones del usuario',
          responses: { '200': { description: 'Notificaciones' } },
        },
        post: {
          tags: ['Notifications'],
          summary: 'Crear notificación interna o de servicio',
          responses: { '201': { description: 'Notificación creada' } },
        },
      },
      '/notifications/{id}/read': {
        patch: {
          tags: ['Notifications'],
          summary: 'Marcar notificación como leída',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { '200': { description: 'Notificación actualizada' } },
        },
      },
      '/api-keys': {
        get: {
          tags: ['ApiKeys'],
          summary: 'Listar claves API empresariales (sin exponer secretos)',
          responses: { '200': { description: 'Claves API activas y revocadas' } },
        },
        post: {
          tags: ['ApiKeys'],
          summary: 'Generar clave API empresarial o de socio con scopes definidos',
          responses: { '201': { description: 'Clave emitida (se muestra una sola vez)' } },
        },
      },
      '/api-keys/{id}': {
        delete: {
          tags: ['ApiKeys'],
          summary: 'Revocar una clave API inmediatamente',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { '200': { description: 'Clave revocada' } },
        },
      },
      '/webhooks': {
        get: {
          tags: ['Webhooks'],
          summary: 'Listar suscripciones webhook y entregas recientes',
          responses: { '200': { description: 'Suscripciones y entregas' } },
        },
        post: {
          tags: ['Webhooks'],
          summary: 'Registrar endpoint webhook HTTPS firmado con HMAC-SHA256',
          responses: { '201': { description: 'Webhook registrado con secreto whsec_' } },
        },
      },
      '/webhooks/{id}/test': {
        post: {
          tags: ['Webhooks'],
          summary: 'Enviar evento de prueba firmado HMAC-SHA256',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { '200': { description: 'Resultado de la entrega de prueba' } },
        },
      },
      '/webhooks/{id}': {
        delete: {
          tags: ['Webhooks'],
          summary: 'Eliminar suscripción webhook',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { '200': { description: 'Webhook eliminado' } },
        },
      },
      '/audit-logs': {
        get: {
          tags: ['Audit'],
          summary: 'Consultar registros persistentes de auditoría',
          responses: { '200': { description: 'Eventos de auditoría ordenados descendentemente' } },
        },
      },
      '/partners/no-me-lavo/links': {
        get: {
          tags: ['Partner: No Me Lavo'],
          summary: 'Listar vínculos opacos entre vehículos TroPass y clientes No Me Lavo',
          responses: { '200': { description: 'Vínculos activos sin bases de datos compartidas' } },
        },
        post: {
          tags: ['Partner: No Me Lavo'],
          summary: 'Vincular referencia externa de No Me Lavo con un vehículo TroPass autorizado',
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/NoMeLavoLinkInput' } },
            },
          },
          responses: { '201': { description: 'Vínculo desacoplado creado' } },
        },
      },
      '/partners/no-me-lavo/mobility-summary': {
        get: {
          tags: ['Partner: No Me Lavo'],
          summary:
            'Consulta desacoplada de elegibilidad de movilidad para No Me Lavo (sin PII ni acceso directo a BD)',
          responses: { '200': { description: 'Resumen mínimo consentido de vehículos vinculados' } },
        },
      },
      '/partners/no-me-lavo/events': {
        post: {
          tags: ['Partner: No Me Lavo'],
          summary: 'Recibir eventos de negocio desde No Me Lavo (ej. lavado completado o beneficio)',
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/NoMeLavoEventInput' } },
            },
          },
          responses: { '201': { description: 'Evento procesado con idempotencia y auditoría' } },
        },
      },
    },
  };
}
