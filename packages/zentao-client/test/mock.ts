export type Route = (url: URL, request: Request) => Response | Promise<Response>;

export function startMock(routes: Map<string, Route>) {
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      const route = routes.get(url.pathname);
      if (!route) {
        return Response.json(
          { status: "fail", message: `not mocked: ${request.method} ${url.pathname}` },
          { status: 404 },
        );
      }
      return route(url, request);
    },
  });

  return { server, baseUrl: `http://127.0.0.1:${server.port}` };
}
