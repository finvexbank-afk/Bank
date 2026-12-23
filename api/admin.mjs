// Vercel adapter for the shared admin function (same pattern as api/transfer.mjs).
const readBody = async (req) => {
    if (req.body !== undefined && req.body !== null) {
        if (typeof req.body === 'string') return req.body || '{}';
        if (Buffer.isBuffer(req.body)) return req.body.toString('utf8') || '{}';
        try {
            return JSON.stringify(req.body);
        } catch {
            return '{}';
        }
    }

    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8') || '{}';
};

export default async function admin(req, res) {
    let handler;

    try {
        ({ handler } = await import('../netlify/functions/admin.mjs'));
    } catch (error) {
        console.error('[api/admin] cannot load shared handler:', error);
        return res.status(500).json({
            error: `Impossible de charger le module partagé: ${error?.message || 'unknown'}`,
            code: error?.code || null
        });
    }

    try {
        const event = {
            httpMethod: req.method || 'POST',
            headers: req.headers || {},
            body: await readBody(req)
        };

        const result = await handler(event);

        res.status(result.statusCode || 200);
        Object.entries(result.headers || {}).forEach(([key, value]) => res.setHeader(key, value));
        res.send(result.body);
    } catch (error) {
        console.error('[api/admin] adapter failure:', error);
        res.status(500).json({ error: `Adapter failure: ${error?.message || 'unknown error'}` });
    }
}
