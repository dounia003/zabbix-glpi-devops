// webhook-glpi.js
const axios = require("axios");

// ----- Logger style Zabbix -----
global.Zabbix = { log: (level, msg) => console.log('Zabbix.log[' + level + ']: ' + msg) };

// ----- HttpRequest basé sur axios -----
global.HttpRequest = function () {
  this.headers = {};

  this.addHeader = (header) => {
    const [k, v] = header.split(":").map((s) => s.trim());
    this.headers[k] = v;
  };

  this.clearHeader = () => {
    this.headers = {};
  };

  this.jsonRequest = async (method, url, data) => {
    try {
      Zabbix.log(4, `[HTTP ${method.toUpperCase()}] ${url} -> ${JSON.stringify(data)}`);
      const resp = await axios({
        method,
        url,
        headers: this.headers,
        data,
        validateStatus: () => true
      });
      Zabbix.log(4, `[HTTP RESPONSE] ${JSON.stringify(resp.data)}`);
      this.lastStatus = resp.status;
      return resp.data;
    } catch (err) {
      console.error("HTTP Error:", err.message);
      throw err;
    }
  };

  this.getStatus = () => this.lastStatus || 200;
};

// ---- Exemple de valeur de test ----
const value = JSON.stringify({
  alert_subject: "Test Alert",
  alert_message: "Ceci est un test",
  zabbix_url: "http://10.0.2.15/zabbix/",
  glpi_url: "http://192.168.100.10:8080/glpi",
  glpi_token: "wmJVYCVS7Z8PKITcYmsuz1Bgf4ELyZeiM4PQBou5",      // ⚠️ remplace par ton vrai user token GLPI
  glpi_app_token: "mHFkveLhhLou1sHYrb2lq2eDpwMUrVGNKibrnLNE",   // ⚠️ remplace par ton vrai app token GLPI
  event_source: "0",
  event_value: "1",
  event_update_status: "0",
  trigger_id: 101,
  event_id: 202,
  http_proxy: ""
});

// --- Logger interne ---
const CLogger = function (serviceName) {
  this.serviceName = serviceName;
  this.INFO = 4;
  this.WARN = 3;
  this.ERROR = 2;
  this.log = function (level, msg) {
    Zabbix.log(level, "[" + this.serviceName + "] " + msg);
  };
};

// ---- Classe Webhook GLPI ----
const GLPi = function (value) {
  try {
    this.params = JSON.parse(value);
    this.request = new HttpRequest();
    this.httpProxy = this.params.http_proxy;

    this.run = async function () {
      // authentification
      this.params.authToken = await this.getAuthToken();

      // création d’un ticket
      const ticketId = await this.createTicket();
      return { tags: { __glpi_ticket_id: ticketId, __glpi_occurrence_count: 1 } };
    };
  } catch (error) {
    throw "Webhook processing failed: " + error;
  }
};

GLPi.prototype.getAuthToken = async function () {
  this.request.clearHeader();
  this.request.addHeader("Authorization: user_token " + this.params.glpi_token);
  this.request.addHeader("App-Token: " + this.params.glpi_app_token);

  const resp = await this.request.jsonRequest("post", this.params.glpi_url + "/apirest.php/initSession");
  if (!resp.session_token) throw "GLPI session token not received";
  return resp.session_token;
};

GLPi.prototype.createTicket = async function () {
  this.request.clearHeader();
  this.request.addHeader("Session-Token: " + this.params.authToken);
  this.request.addHeader("App-Token: " + this.params.glpi_app_token);

  const data = {
    input: {
      name: this.params.alert_subject,
      urgency: 2,
      content:
        this.params.alert_message +
        "<br> <a href=" +
        this.params.zabbix_url +
        ">Lien vers le problème Zabbix</a>"
    }
  };

  const resp = await this.request.jsonRequest("post", this.params.glpi_url + "/apirest.php/Ticket/", data);
  if (!resp.id) throw "Cannot create GLPI ticket";
  return resp.id;
};

// ---- EXECUTION ----
(async () => {
  const Logger = new CLogger("GLPi Webhook");
  try {
    const hook = new GLPi(value);
    const result = await hook.run();
    Logger.log(Logger.INFO, "=== RESULT === " + JSON.stringify(result));
  } catch (error) {
    Logger.log(Logger.WARN, "notification failed: " + error);
    throw "Sending failed: " + error;
  }
})();
