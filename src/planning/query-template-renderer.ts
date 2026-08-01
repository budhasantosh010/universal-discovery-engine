const PLACEHOLDER = /{{([a-z]+)}}/g;

export interface QueryVariables {
  subject?: string | undefined;
  buyer?: string | undefined;
  pain?: string | undefined;
  competitor?: string | undefined;
  workaround?: string | undefined;
  country?: string | undefined;
  region?: string | undefined;
  city?: string | undefined;
  signal?: string | undefined;
}

export function renderQueryTemplate(
  template: string,
  variables: QueryVariables,
): { query?: string; unresolved: string[] } {
  const unresolved: string[] = [];
  const query = template
    .replace(PLACEHOLDER, (_match, key: keyof QueryVariables) => {
      const value = variables[key]?.trim();
      if (!value) {
        unresolved.push(key);
        return "";
      }
      return value;
    })
    .replace(/\s+/g, " ")
    .trim();

  return unresolved.length > 0 || query.length === 0 ? { unresolved } : { query, unresolved };
}
