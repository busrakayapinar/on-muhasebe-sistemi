import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ACCESS_RULE, type AccessRule } from '../../src/common/access/access.decorator';

export type RouteMethod = 'get' | 'post' | 'patch' | 'delete';
export interface Route {
  method: RouteMethod;
  /** `/companies/:companyId/...` biçiminde, `/api/v1` öneki olmadan. */
  path: string;
  key: string;
  rule: AccessRule;
  handler: object;
}

/** Uygulamadaki bütün uçlar, koddan okunur: yeni eklenen uç testlere kendiliğinden girer. */
export function listRoutes(app: NestExpressApplication): Route[] {
  const routes: Route[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      if (typeof metatype !== 'function') continue;
      const prefix = Reflect.getMetadata(PATH_METADATA, metatype) as string;
      const prototype = metatype.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name];
        if (typeof handler !== 'function') continue;
        const verb = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (verb === undefined) continue;
        const method = RequestMethod[verb].toLowerCase() as RouteMethod;
        const suffix = Reflect.getMetadata(PATH_METADATA, handler) as string;
        const path = `/${[prefix, suffix]
          .map((part) => part.replace(/^\/|\/$/g, ''))
          .filter(Boolean)
          .join('/')}`;
        const rule = (Reflect.getMetadata(ACCESS_RULE, handler) ??
          Reflect.getMetadata(ACCESS_RULE, metatype)) as AccessRule;
        routes.push({ method, path, key: `${method.toUpperCase()} ${path}`, rule, handler });
      }
    }
  }
  return routes;
}

export const params = (path: string): string[] =>
  [...path.matchAll(/:(\w+)/g)].map(([, name]) => name ?? '');

export const fill = (path: string, values: Record<string, string>): string =>
  path.replace(/:(\w+)/g, (_, name: string) => values[name] ?? '');
