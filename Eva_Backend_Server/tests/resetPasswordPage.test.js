const request = require("supertest");
const app = require("../app");

describe("GET /api/auth/reset-password (self-served reset page)", () => {
  it("serves the HTML reset form with the token and a matching CSP script nonce", async () => {
    const res = await request(app).get("/api/auth/reset-password?token=abc123def");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/html/);
    expect(res.text).toContain("Reset your EVA password");
    // Token is injected into the page so the form can POST it back.
    expect(res.text).toContain("abc123def");

    // Helmet's default CSP blocks inline scripts; the handler must set a nonce
    // on this response AND on the <script> tag, or the form JS won't run.
    const csp = res.headers["content-security-policy"] || "";
    const nonceMatch = csp.match(/script-src 'nonce-([^']+)'/);
    expect(nonceMatch).not.toBeNull();
    expect(res.text).toContain(`nonce="${nonceMatch[1]}"`);
  });

  it("does not let a crafted token break out of the script block", async () => {
    const attack = '</script><form action="https://evil.example"><input name="pw">';
    const res = await request(app).get(
      `/api/auth/reset-password?token=${encodeURIComponent(attack)}`,
    );

    expect(res.status).toBe(200);
    expect(res.text).not.toContain("<form action=");
    expect(res.text.match(/<\/script>/g)).toHaveLength(1);

    // Escaping must not change the value the page sends back to the server.
    const literal = res.text.match(/var TOKEN = (".*");/)[1];
    expect(JSON.parse(literal)).toBe(attack);
  });

  it("only allows the page to submit forms to its own origin", async () => {
    const res = await request(app).get("/api/auth/reset-password?token=abc");
    const csp = res.headers["content-security-policy"] || "";

    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("base-uri 'none'");
  });

  it("still returns the page (no crash) when the token is missing", async () => {
    const res = await request(app).get("/api/auth/reset-password");
    expect(res.status).toBe(200);
    expect(res.text).toContain("Reset your password");
  });
});
