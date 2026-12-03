// Minimal OpenAI-compatible server for local Deskling chat tests.
// Run: bun scripts/mock-ai.mjs
const PORT = 8787;
const encoder = new TextEncoder();

const server = Bun.serve({
  port: PORT,
  hostname: '127.0.0.1',
  async fetch(request) {
    const url = new URL(request.url);

    // Used by the chat panel's "测试连接" button.
    if (request.method === 'GET' && url.pathname.endsWith('/models')) {
      return Response.json({ object: 'list', data: [{ id: 'mock', object: 'model' }] });
    }

    if (request.method !== 'POST' || !url.pathname.endsWith('/chat/completions')) {
      return new Response('not found', { status: 404 });
    }

    const body = await request.json().catch(() => ({}));
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const last = [...messages].reverse().find((m) => m && m.role === 'user');
    const content = last?.content;
    const parts = Array.isArray(content) ? content : [];
    const imageCount = parts.filter((part) => part && part.type === 'image_url').length;
    const userImageCounts = messages
      .filter((m) => m && m.role === 'user')
      .map((m) =>
        Array.isArray(m.content) ? m.content.filter((p) => p?.type === 'image_url').length : 0,
      );
    const userText =
      typeof content === 'string'
        ? content
        : (parts.find((part) => part && part.type === 'text')?.text ?? '');
    console.log(
      `[mock-ai] model=${body.model ?? '?'} user=${userText} images=${imageCount} historyUserImages=${JSON.stringify(userImageCounts)}`,
    );
    const system = messages.find((m) => m && m.role === 'system');
    if (system) {
      const prompt =
        typeof system.content === 'string' ? system.content : JSON.stringify(system.content);
      console.log(`[mock-ai] system=${prompt.replace(/\s+/g, ' ').slice(0, 420)}`);
    }

    const slow = userText.toLowerCase().includes('slow');
    const action = userText.includes('动作') ? 'click-2' : 'click-1';
    const prefix = imageCount > 0 ? `我看到 ${imageCount} 张图片啦。` : '';
    const text = slow
      ? `收到：${userText}。${prefix}这是一个慢速回复，用来测试停止按钮；我会一点一点地说，你随时可以按停止。 [anim:${action}]`
      : `收到：${userText || '（图片）'} ${prefix}我在这里呢。 [anim:${action}]`;
    const pieces = [...text];
    const delay = slow ? 220 : 120;

    const stream = new ReadableStream({
      start(controller) {
        let i = 0;
        let timer = null;
        const stop = () => {
          if (timer !== null) clearInterval(timer);
          timer = null;
          try {
            controller.close();
          } catch {
            /* already closed by the client */
          }
        };
        request.signal.addEventListener('abort', stop);
        timer = setInterval(() => {
          try {
            if (i >= pieces.length) {
              controller.enqueue(encoder.encode('data: [DONE]\n\n'));
              stop();
              return;
            }
            const piece = pieces[i] ?? '';
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`,
              ),
            );
            i += 1;
          } catch {
            stop();
          }
        }, delay);
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  },
});

console.log(`[mock-ai] listening on http://127.0.0.1:${server.port}/v1`);
