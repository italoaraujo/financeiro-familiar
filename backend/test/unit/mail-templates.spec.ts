import {
  escapeHtml,
  renderBaseEmailLayout,
} from '../../src/modules/mail/templates/base-layout.template';
import {
  renderPasswordChangedEmail,
  renderPasswordResetEmail,
} from '../../src/modules/mail/templates/password-reset.template';
import { renderFamilyInvitationEmail } from '../../src/modules/mail/templates/family-invitation.template';

describe('Mail templates (MAIL-06)', () => {
  it('escapeHtml must escape &, <, >, ", and single quotes', () => {
    const raw = `<script>alert("xss" & 'test')</script>`;
    expect(escapeHtml(raw)).toBe(
      '&lt;script&gt;alert(&quot;xss&quot; &amp; &#39;test&#39;)&lt;/script&gt;',
    );
  });

  it('renderBaseEmailLayout must escape preheader, title, and footerNote inside table layout', () => {
    const html = renderBaseEmailLayout({
      preheader: '<b>pre</b>',
      title: 'Título <XSS>',
      bodyHtml: '<p>Corpo seguro</p>',
      footerNote: 'Rodapé "seguro"',
    });

    expect(html).toContain('role="presentation"');
    expect(html).toContain('#0f172a');
    expect(html).toContain('<img src="cid:financas-familiar-logo" alt="Finanças Familiar"');
    expect(html).toContain('&lt;b&gt;pre&lt;/b&gt;');
    expect(html).toContain('Título &lt;XSS&gt;');
    expect(html).toContain('<p>Corpo seguro</p>');
    expect(html).toContain('Rodapé &quot;seguro&quot;');
    expect(html).not.toContain('Título <XSS>');
  });

  it('renderBaseEmailLayout must escape custom logoSrc attribute', () => {
    const html = renderBaseEmailLayout({
      preheader: 'p',
      title: 't',
      bodyHtml: '<p>b</p>',
      logoSrc: 'https://cdn.example.com/logo.png" onerror="alert(1)',
    });

    expect(html).toContain(
      'src="https://cdn.example.com/logo.png&quot; onerror=&quot;alert(1)"',
    );
    expect(html).not.toContain('onerror="alert(1)"');
  });

  it('renderPasswordResetEmail must escape userName and resetUrl, include expiration and plain text', () => {
    const resetUrl = 'https://app.example.com/reset-password?token=abc&x="1"';
    const result = renderPasswordResetEmail({
      userName: '<img src=x onerror=alert(1)>',
      resetUrl,
      expiresInMinutes: 30,
    });

    expect(result.subject).toBe('Redefinição de senha - Finanças Familiar');
    expect(result.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(result.html).not.toContain('<img src=x onerror=alert(1)>');
    expect(result.html).toContain(
      'https://app.example.com/reset-password?token=abc&amp;x=&quot;1&quot;',
    );
    expect(result.html).toContain('30 minutos');

    expect(result.text).toContain('<img src=x onerror=alert(1)>');
    expect(result.text).toContain(resetUrl);
    expect(result.text).toContain('30 minutos');
  });

  it('renderPasswordChangedEmail must format changedAt in pt-BR America/Sao_Paulo and escape values', () => {
    const changedAt = new Date('2026-12-31T15:30:00.000Z');
    const loginUrl = 'https://app.example.com/login?from="email"&a=1';
    const result = renderPasswordChangedEmail({
      userName: 'Ana <Silva>',
      changedAt,
      loginUrl,
    });

    expect(result.subject).toBe('Sua senha foi alterada - Finanças Familiar');
    expect(result.html).toContain('Ana &lt;Silva&gt;');
    expect(result.html).not.toContain('Ana <Silva>');
    expect(result.html).toContain('12:30');
    expect(result.html).toContain('31 de dezembro de 2026');
    expect(result.html).toContain(
      'https://app.example.com/login?from=&quot;email&quot;&amp;a=1',
    );

    expect(result.text).toContain('Ana <Silva>');
    expect(result.text).toContain('12:30');
    expect(result.text).toContain('31 de dezembro de 2026');
    expect(result.text).toContain(loginUrl);
  });

  it('renderFamilyInvitationEmail must strip CRLF in subject, map PT-BR role labels, escape HTML, include inline logo CID and plain text', () => {
    const acceptUrl = 'https://app.example.com/family?ref="mail"&a=1';
    const base = {
      invitedUserName: 'Maria <Convidada>',
      inviterName: 'João "Admin"',
      familyName: 'Família\r\nSilva <Teste>',
      acceptUrl,
    };

    const adminMail = renderFamilyInvitationEmail({ ...base, role: 'ADMIN' });
    expect(adminMail.subject).toBe(
      'Convite para o grupo familiar Família Silva <Teste> - Finanças Familiar',
    );
    expect(adminMail.subject).not.toMatch(/[\r\n]/);
    expect(adminMail.html).toContain('cid:financas-familiar-logo');
    expect(adminMail.html).toContain('Maria &lt;Convidada&gt;');
    expect(adminMail.html).toContain('João &quot;Admin&quot;');
    expect(adminMail.html).toContain('Família');
    expect(adminMail.html).toContain('Silva &lt;Teste&gt;');
    expect(adminMail.html).toContain('Administrador');
    expect(adminMail.html).toContain(
      'https://app.example.com/family?ref=&quot;mail&quot;&amp;a=1',
    );
    expect(adminMail.text).toContain('Maria <Convidada>');
    expect(adminMail.text).toContain('Administrador');
    expect(adminMail.text).toContain(acceptUrl);
    expect(adminMail.text).toContain('Grupo Familiar');

    expect(renderFamilyInvitationEmail({ ...base, role: 'MEMBER' }).html).toContain('Membro');
    expect(renderFamilyInvitationEmail({ ...base, role: 'VIEWER' }).html).toContain(
      'Visualizador (Somente Leitura)',
    );
  });
});
