import { readFile } from 'node:fs/promises';
import $RefParser from '@apidevtools/json-schema-ref-parser';
import { parse } from 'yaml';

// src/ e dist/ ficam na mesma profundidade, então o caminho vale para os dois.
const contractUrl = new URL('../../contract/openapi.yaml', import.meta.url);

type Content = { content?: Record<string, { schema: object }> };

export interface Contract {
  paths: Record<string, Record<string, { requestBody?: Content; responses: Record<string, Content> }>>;
}

export async function loadContract(): Promise<Contract> {
  const document = parse(await readFile(contractUrl, 'utf8'));
  return (await $RefParser.dereference(document)) as unknown as Contract;
}

export function responseSchema(contract: Contract, path: string, method: string): object {
  const schema = contract.paths[path]?.[method]?.responses['200']?.content?.['application/json']?.schema;
  if (!schema) throw new Error(`O contrato não tem resposta 200 para ${method.toUpperCase()} ${path}`);
  return schema;
}

export function requestSchema(contract: Contract, path: string, method: string): object {
  const schema = contract.paths[path]?.[method]?.requestBody?.content?.['application/json']?.schema;
  if (!schema) throw new Error(`O contrato não tem corpo para ${method.toUpperCase()} ${path}`);
  return schema;
}
