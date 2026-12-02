// Provides API documentation: Swagger UI at /docs and the raw file at /docs/openapi.yaml
// (which can be imported directly into Postman). The source of truth is the openapi.yaml file in the project folder.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { parse } from 'yaml';

const specPath = fileURLToPath(new URL('../openapi.yaml', import.meta.url));
const raw = readFileSync(specPath, 'utf8');
const spec = parse(raw) as Record<string, unknown>;

export const docsRouter = Router();

docsRouter.get('/openapi.yaml', (_req, res) => {
  res.type('text/yaml').send(raw);
});

docsRouter.use('/', swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: 'WorkTicket API' }));