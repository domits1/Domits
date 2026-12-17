import { SESClient, SendEmailCommand } from "@aws-sdk/client-ses";

const sesClient = new SESClient({ region: "eu-north-1" });
const SENDER_ADDRESS = "teamdomits@gmail.com";
const MAX_SENDER_NAME_LENGTH = 64;
const MAX_ENCODED_WORD_BYTES = 45;
const ESCAPED_MATCH = String.raw`\$&`;
const EMAIL_ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

const cleanSenderName = (value) =>
    typeof value === "string"
        ? Array.from(value.replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ").trim())
              .slice(0, MAX_SENDER_NAME_LENGTH)
              .join("")
              .trim()
        : "";

const encodedWords = (name) => {
    const chunks = [""];
    for (const character of name) {
        const last = chunks.at(-1);
        if (Buffer.byteLength(last + character, "utf8") > MAX_ENCODED_WORD_BYTES) {
            chunks.push(character);
        } else {
            chunks[chunks.length - 1] = last + character;
        }
    }
    return chunks.map((chunk) => `=?UTF-8?B?${Buffer.from(chunk, "utf8").toString("base64")}?=`).join(" ");
};

const displayName = (name) =>
    /^[\x20-\x7e]*$/.test(name) ? `"${name.replace(/["\\]/g, ESCAPED_MATCH)}"` : encodedWords(name);

const sourceFor = (senderName) => {
    const name = cleanSenderName(senderName);
    return name ? `${displayName(name)} <${SENDER_ADDRESS}>` : SENDER_ADDRESS;
};

const replyToFor = (value) => (typeof value === "string" && EMAIL_ADDRESS.test(value.trim()) ? [value.trim()] : null);

export const handler = async (event) => {
    try {
        const requestBody = typeof event.body === "string" ? JSON.parse(event.body) : event.body;
        const { toEmail, subject, body, htmlBody, senderName, replyTo } = requestBody ?? {};
        const replyToAddresses = replyToFor(replyTo);

        if (!toEmail || !subject || !body) {
            return {
                statusCode: 400,
                body: JSON.stringify({ message: "Missing required parameters." })
            };
        }

        if (htmlBody !== undefined && typeof htmlBody !== "string") {
            return {
                statusCode: 400,
                body: JSON.stringify({ message: "htmlBody must be a string." })
            };
        }

        const params = {
            Destination: { ToAddresses: [toEmail] },
            Message: {
                Body: {
                    Text: { Charset: "UTF-8", Data: body },
                    ...(htmlBody?.trim() ? { Html: { Charset: "UTF-8", Data: htmlBody } } : {})
                },
                Subject: { Charset: "UTF-8", Data: subject }
            },
            Source: sourceFor(senderName),
            ...(replyToAddresses ? { ReplyToAddresses: replyToAddresses } : {})
        };

        await sesClient.send(new SendEmailCommand(params));

        return {
            statusCode: 200,
            body: JSON.stringify({ message: "Email sent successfully!" })
        };
    } catch (error) {
        console.error("Error sending email:", error);
        return {
            statusCode: 500,
            body: JSON.stringify({ message: "Failed to send email." })
        };
    }
};
