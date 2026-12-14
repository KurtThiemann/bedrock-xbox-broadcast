/**
 * Xbox Live `XErr` codes, from MinecraftAuth's `XblRequestException` (which takes them from Microsoft's xbox-live-api).
 * Only the ones a server owner can act on have a message.
 */
export class XboxErrorCodes {
    private static readonly NAMES = new Map<number, string>([
        [0x87dd0003, "AM_E_XASD_UNEXPECTED"],
        [0x87dd0004, "AM_E_XASU_UNEXPECTED"],
        [0x87dd0005, "AM_E_XAST_UNEXPECTED"],
        [0x87dd0006, "AM_E_XSTS_UNEXPECTED"],
        [0x87dd0007, "AM_E_XDEVICE_UNEXPECTED"],
        [0x87dd0009, "AM_E_NOT_AUTHORIZED"],
        [0x87dd000a, "AM_E_FORBIDDEN"],
        [0x87dd000f, "AM_E_DEVICE_NOT_AUTHENTICATED"],
        [0x8015dc03, "XO_E_ENFORCEMENT_BAN"],
        [0x8015dc05, "XO_E_ACCOUNT_PARENTALLY_RESTRICTED"],
        [0x8015dc09, "XO_E_ACCOUNT_CREATION_REQUIRED"],
        [0x8015dc0a, "XO_E_ACCOUNT_TERMS_OF_USE_NOT_ACCEPTED"],
        [0x8015dc0b, "XO_E_ACCOUNT_COUNTRY_NOT_AUTHORIZED"],
        [0x8015dc0c, "XO_E_ACCOUNT_AGE_VERIFICATION_REQUIRED"],
        [0x8015dc0d, "XO_E_ACCOUNT_CURFEW"],
        [0x8015dc0e, "XO_E_ACCOUNT_CHILD_NOT_IN_FAMILY"],
        [0x8015dc10, "XO_E_ACCOUNT_MAINTENANCE_REQUIRED"],
        [0x8015dc13, "XO_E_ACCOUNT_NAME_CHANGE_REQUIRED"],
        [0x8015dc14, "XO_E_DEVICE_CHALLENGE_REQUIRED"],
        [0x8015dc16, "XO_E_SIGNIN_COUNT_BY_DEVICE_TYPE_EXCEEDED"],
        [0x8015dc20, "XO_E_EXPIRED_DEVICE_TOKEN"],
        [0x8015dc21, "XO_E_EXPIRED_TITLE_TOKEN"],
        [0x8015dc22, "XO_E_EXPIRED_USER_TOKEN"],
        [0x8015dc23, "XO_E_INVALID_DEVICE_TOKEN"],
        [0x8015dc24, "XO_E_INVALID_TITLE_TOKEN"],
        [0x8015dc25, "XO_E_INVALID_USER_TOKEN"],
    ]);

    private static readonly MESSAGES = new Map<number, string>([
        [0x8015dc03, "The account is banned from Xbox Live."],
        [0x8015dc05, "The account is restricted by parental settings."],
        [0x8015dc09, "The account has no Xbox profile yet: sign in once at https://www.xbox.com/live to create one."],
        [0x8015dc0a, "The account hasn't accepted the Xbox terms of use: sign in at https://www.xbox.com/live to accept them."],
        [0x8015dc0b, "Xbox Live isn't available in the account's country."],
        [0x8015dc0c, "The account needs age verification: sign in at https://login.live.com/login.srf."],
        [0x8015dc0e, "The account is a child account outside a Microsoft family; use an adult account."],
    ]);

    /** Codes after which the device, user and title tokens should be obtained again. */
    private static readonly STALE_TOKEN = new Set([0x8015dc20, 0x8015dc21, 0x8015dc22, 0x8015dc23, 0x8015dc24, 0x8015dc25]);

    static name(code: number): string {
        return XboxErrorCodes.NAMES.get(code) ?? `XErr ${code}`;
    }

    static message(code: number): string {
        return XboxErrorCodes.MESSAGES.get(code) ?? "Xbox Live refused the request.";
    }

    static isStaleToken(name: string | undefined): boolean {
        return [...XboxErrorCodes.STALE_TOKEN].some((code) => XboxErrorCodes.name(code) === name);
    }
}
