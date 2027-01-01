// Stands in for the 1Password app's library in scripts/check-companion.mjs: the same two
// functions, and a vault with made-up logins. Only a companion built for the checks
// (-tags standin) loads it. It looks for words in the request instead of reading its JSON,
// which the companion always writes the same way.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#define SHARED __declspec(dllexport)
#else
#define SHARED __attribute__((visibility("default")))
#endif

#define SITE(url) "\"category\":\"Login\",\"vaultId\":\"v1\",\"state\":\"active\",\"websites\":[{\"url\":\"" url "\",\"label\":\"website\",\"autofillBehavior\":\"AnywhereOnWebsite\"}]"
#define FIELD(id, type, value) "{\"id\":\"" id "\",\"title\":\"" id "\",\"fieldType\":\"" type "\",\"value\":\"" value "\"}"

static const char *VAULTS = "[{\"id\":\"v1\",\"title\":\"Personal\"},{\"id\":\"v2\",\"title\":\"Family\"}]";
static const char *ITEMS =
    "[{\"id\":\"ada\",\"title\":\"Shop\"," SITE("http://127.0.0.1") "},"
    "{\"id\":\"work\",\"title\":\"Shop at work\"," SITE("http://127.0.0.1") "},"
    "{\"id\":\"clinic\",\"title\":\"Private clinic\"," SITE("https://clinic.test") "},"
    "{\"id\":\"visa\",\"title\":\"Everyday Visa\",\"category\":\"CreditCard\",\"state\":\"active\",\"websites\":[]},"
    "{\"id\":\"home\",\"title\":\"Ada at home\",\"category\":\"Identity\",\"state\":\"active\",\"websites\":[]}]";
static const char *VISA =
    "{\"id\":\"visa\",\"fields\":[" FIELD("cardholder", "Text", "Ada Lovelace") "," FIELD("type", "CreditCardType", "Visa") "," FIELD("ccnum", "CreditCardNumber", "4242424242424242") "," FIELD("cvv", "Concealed", "737") "," FIELD("expiry", "MonthYear", "03/2031") "]}";
static const char *HOME =
    "{\"id\":\"home\",\"fields\":[" FIELD("firstname", "Text", "Ada") "," FIELD("lastname", "Text", "Lovelace") "," FIELD("email", "Email", "ada@example.test") "," FIELD("defphone", "Phone", "416-555-0148") ","
    "{\"id\":\"address\",\"title\":\"address\",\"fieldType\":\"Address\",\"value\":\"\",\"details\":{\"type\":\"Address\",\"content\":{\"street\":\"12 Engine Street\",\"city\":\"Toronto\",\"country\":\"ca\",\"zip\":\"M5V 2T6\",\"state\":\"ON\"}}}]}";
static const char *ADA =
    "{\"id\":\"ada\",\"fields\":[" FIELD("username", "Text", "ada@example.test") "," FIELD("password", "Concealed", "Corr3ct!horse&battery") ","
    "{\"id\":\"TOTP_1\",\"title\":\"one-time password\",\"sectionId\":\"more\",\"fieldType\":\"Totp\",\"value\":\"otpauth://totp/x\",\"details\":{\"type\":\"Otp\",\"content\":{\"code\":\"246810\"}}}]}";
static const char *WORK = "{\"id\":\"work\",\"fields\":[" FIELD("username", "Text", "work@example.test") "," FIELD("password", "Concealed", "wr0ng-Passw0rd") "]}";

static int digit(char c) {
    const char *all = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", *at = c ? strchr(all, c) : NULL;
    return at ? (int)(at - all) : -1;
}

// The request's payload, which is base64, as text. The caller frees it.
static char *payload(const char *request) {
    char *out = calloc(strlen(request) + 1, 1), *to = out;
    const char *from = strstr(request, "\"payload\":\"");
    unsigned bits = 0;
    int have = 0;
    for (from = from ? from + 11 : ""; digit(*from) >= 0; from++) {
        bits = bits << 6 | (unsigned)digit(*from);
        if ((have += 6) >= 8) *to++ = (char)(bits >> (have -= 8) & 255);
    }
    return out;
}

static const char *answer(const char *request, const char *body, int *ok) {
    *ok = 1;
    if (!strstr(request, "\"account_name\":\"Test account\"") && !strstr(request, "\"account_name\":\"TESTACCOUNT\"")) { *ok = 0; return "{\"name\":\"Other\",\"message\":\"no account by that name\"}"; }
    if (strstr(request, "\"kind\":\"init_client\"")) return "1";
    if (strstr(body, "\"name\":\"VaultsList\"")) return VAULTS;
    if (strstr(body, "\"name\":\"ItemsList\"")) return strstr(body, "\"vault_id\":\"v1\"") ? ITEMS : "[]";
    if (strstr(body, "\"name\":\"ItemsGet\"")) return strstr(body, "\"item_id\":\"ada\"") ? ADA : strstr(body, "\"item_id\":\"visa\"") ? VISA : strstr(body, "\"item_id\":\"home\"") ? HOME : WORK;
    *ok = 0;
    return "{\"name\":\"Other\",\"message\":\"unknown call\"}";
}

SHARED int32_t op_sdk_ipc_send_message(const uint8_t *message, size_t length, uint8_t **out, size_t *out_length, size_t *out_capacity) {
    char *request = calloc(length + 1, 1);
    memcpy(request, message, length);
    char *body = payload(request);
    int ok;
    const char *value = answer(request, body, &ok);
    // Bytes as a list of numbers, the way the app writes them.
    size_t room = strlen(value) * 4 + 64;
    char *reply = malloc(room);
    size_t at = (size_t)snprintf(reply, room, "{\"success\":%s,\"payload\":[", ok ? "true" : "false");
    for (const char *c = value; *c; c++) at += (size_t)snprintf(reply + at, room - at, "%s%u", c == value ? "" : ",", (unsigned)(uint8_t)*c);
    at += (size_t)snprintf(reply + at, room - at, "]}");
    free(request);
    free(body);
    *out = (uint8_t *)reply;
    *out_length = at;
    *out_capacity = room;
    return 0;
}

SHARED void op_sdk_ipc_free_response(uint8_t *buffer, size_t length, size_t capacity) {
    (void)length;
    (void)capacity;
    free(buffer);
}
