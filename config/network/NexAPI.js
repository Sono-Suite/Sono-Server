module.exports = {
    enabled: process.env.NEXAPI_ENABLED === "true",

    apiServer: process.env.SERVER_URL ?? "",
    apiToken: process.env.SERVER_TOKEN ?? "",
    header: process.env.SERVER_HEADER ?? "",

    apiExt: "/api/v1",
    reconnectDelay: 5000
};