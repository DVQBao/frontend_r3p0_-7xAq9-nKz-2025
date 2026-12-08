const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const frontendRoot = path.resolve(__dirname, '..');
const authSource = fs.readFileSync(path.join(frontendRoot, 'auth.js'), 'utf8');
const authHtml = fs.readFileSync(path.join(frontendRoot, 'auth', 'index.html'), 'utf8');
const homeHtml = fs.readFileSync(path.join(frontendRoot, 'index.html'), 'utf8');

function assertInlineScriptsParse(filename, html) {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
        .filter((match) => !/type\s*=\s*["'](?:text\/plain|application\/ld\+json)["']/i.test(match[1]))
        .map((match) => match[2])
        .filter((source) => source.trim());
    scripts.forEach((source) => new Function(source));
    assert.ok(scripts.length > 0, `${filename} should contain executable inline scripts`);
}

assert.doesNotMatch(authHtml, /post-login-pro-offer\.js/);
assert.doesNotMatch(authSource, /showProCanvaOfferModal|showPostLoginProOffer/);
assert.doesNotMatch(homeHtml, /tiembanh_open_pro_upgrade_after_login/);

assertInlineScriptsParse('auth/index.html', authHtml);
assertInlineScriptsParse('index.html', homeHtml);

// Exercise the login message gate with both current and older backend responses.
const gateStart = authSource.indexOf('async function checkTiembanhMessage(');
const gateEnd = authSource.indexOf('\nfunction ', gateStart);
assert.ok(gateStart >= 0 && gateEnd > gateStart);
const gateSource = authSource.slice(gateStart, gateEnd);

(async () => {
    for (const payload of [
        { hasMessage: false },
        { hasMessage: true, type: 'pro-canva-offer', offerData: { giftTitle: 'Canva Pro' } },
        { hasMessage: true, type: 'text', message: 'Thông báo mới' }
    ]) {
        let displayed = null;
        const context = {
            BACKEND_URL: 'http://localhost:3000',
            fetch: async () => ({ json: async () => payload }),
            showTiembanhMessage: (data, token, user) => { displayed = { data, token, user }; },
            console: { log() {}, error() {} }
        };
        vm.runInNewContext(gateSource, context);
        const user = { plan: 'free' };
        const shown = await context.checkTiembanhMessage('test-token', user);
        const expected = payload.type === 'text';
        assert.equal(shown, expected);
        if (expected) {
            assert.deepEqual(displayed, { data: payload, token: 'test-token', user });
        } else {
            assert.equal(displayed, null, 'Expired offers must allow normal login without a modal');
        }
    }
    console.log('expired post-login offer frontend tests passed');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
