interface Env {
  CLOUDFLARE_EMAIL_API_TOKEN: string;
  TURNSTILE_SECRET_KEY: string;
}

interface ContactRequest {
  name: string;
  email: string;
  subject: string;
  message: string;
  turnstileToken: string;
}

interface TurnstileResponse {
  success: boolean;
  hostname?: string;
  "error-codes"?: string[];
}

function jsonResponse(data: object, status: number = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  try {
    // 1. Read form data
    const body = await request.json() as ContactRequest;

    const name = typeof body?.name === "string"
      ? body.name.trim() : "";

    const email = typeof body?.email === "string"
      ? body.email.trim() : "";

    const subject = typeof body?.subject === "string"
      ? body.subject.trim() : "";

    const message = typeof body?.message === "string"
      ? body.message.trim() : "";

    const turnstileToken = typeof body?.turnstileToken === "string"
      ? body.turnstileToken.trim() : "";

    // 2. Check required fields
    if (!name || !email || !subject || !message) {
      return jsonResponse({
        success: false,
        message: "Lütfen tüm alanları doldurunuz.",
      }, 400);
    }

    // 3. Validate email address
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(email) || /[\r\n]/.test(email)) {
      return jsonResponse({
        success: false,
        message: "Lütfen geçerli bir e-posta adresi giriniz.",
      }, 400);
    }

    // 4. Check field lengths
    if (
      name.length > 100 ||
      email.length > 254 ||
      subject.length > 150 ||
      message.length > 5000 ||
      /[\r\n]/.test(subject)
    ) {
      return jsonResponse({
        success: false,
        message: "Girilen bilgiler izin verilen sınırları aşıyor.",
      }, 400);
    }

    // 5. Check environment variables
    if (
      !env.CLOUDFLARE_EMAIL_API_TOKEN ||
      !env.TURNSTILE_SECRET_KEY
    ) {
      console.error("Required environment variables are missing.");

      return jsonResponse({
        success: false,
        message: "Mesaj gönderme hizmeti şu anda kullanılamıyor.",
      }, 500);
    }

    // 6. Check Turnstile token
    if (!turnstileToken || turnstileToken.length > 2048) {
      return jsonResponse({
        success: false,
        message: "Lütfen güvenlik doğrulamasını tamamlayınız.",
      }, 400);
    }

    // 7. Verify Turnstile token
    const turnstileFormData = new URLSearchParams();

    turnstileFormData.append(
      "secret",
      env.TURNSTILE_SECRET_KEY
    );

    turnstileFormData.append(
      "response",
      turnstileToken
    );

    const clientIP = request.headers.get("CF-Connecting-IP");

    if (clientIP) {
      turnstileFormData.append("remoteip", clientIP);
    }

    const turnstileResponse = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: turnstileFormData,
      }
    );

    if (!turnstileResponse.ok) {
      console.error("Turnstile verification service failed.");

      return jsonResponse({
        success: false,
        message: "Güvenlik doğrulaması şu anda yapılamıyor. Lütfen tekrar deneyiniz.",
      }, 502);
    }

    const turnstileResult =
      await turnstileResponse.json() as TurnstileResponse;

    // 8. Check Turnstile verification result
    const allowedHostnames = [
      "entirlojistik.com",
      "www.entirlojistik.com",
    ];

    if (
      !turnstileResult.success ||
      !turnstileResult.hostname ||
      !allowedHostnames.includes(turnstileResult.hostname)
    ) {
      console.warn(
        "Turnstile verification failed:",
        turnstileResult["error-codes"]
      );

      return jsonResponse({
        success: false,
        message: "Güvenlik doğrulaması başarısız oldu. Lütfen tekrar deneyiniz.",
      }, 403);
    }

    // 9. Prepare email content
    const emailContent = `
ENTIR Web Sitesi - Yeni İletişim Mesajı

Ad Soyad: ${name}
E-posta: ${email}
Konu: ${subject}

Mesaj:
${message}

----------------------------------------
Bu mesaj ENTIR web sitesi üzerinden gönderilmiştir.
    `.trim();

    // 10. Send email using Cloudflare Email Sending API
    const response = await fetch(
      "https://api.cloudflare.com/client/v4/accounts/73db0544b5163da2c3de17eabc1bd252/email/sending/send",
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.CLOUDFLARE_EMAIL_API_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
            to: "info@entirlojistik.com",
            from: "contact@mail.entirlojistik.com",
            reply_to: email,
            subject: `[ENTIR İletişim] ${subject}`,
            text: emailContent,
        }),
      }
    );

    const result = await response.json() as {
      success?: boolean;
    };

    // 11. Check API response
    if (!response.ok || !result.success) {
      console.error("Email sending failed:", response.status);

      return jsonResponse({
        success: false,
        message: "Mesajınız gönderilemedi. Lütfen tekrar deneyiniz.",
      }, 502);
    }

    // 12. Return success response
    return jsonResponse({
      success: true,
      message: "Mesajınız başarıyla gönderildi.",
    });

  } catch (error) {
    console.error("Contact form error:", error);

    return jsonResponse({
      success: false,
      message: "Beklenmeyen bir hata oluştu. Lütfen tekrar deneyiniz.",
    }, 500);
  }
}