// Parses ';'-separated regex patterns from a config value.
export const parsePatterns = (configName: string, raw: string | null): RegExp[] => {
    if (!raw) return [];

    return raw
        .split(';')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0)
        .map((entry) => {
            try {
                return new RegExp(entry);
            } catch {
                throw new Error(`${configName} contains an invalid regex: ${entry}`);
            }
        });
};
