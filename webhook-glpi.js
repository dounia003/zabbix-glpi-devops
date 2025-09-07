// ----- Simulation des objets Zabbix et HttpRequest pour Node.js -----
global.Zabbix = { log: (level, msg) => console.log('Zabbix.log[' + level + ']: ' + msg) };

// Simulation HttpRequest pour tests (aucun appel réel)
global.HttpRequest = function() {
  this.addHeader = () => {};
  this.clearHeader = () => {};
  this.setProxy = () => {};
  this.post = (url, data) => {
    console.log(`[HTTP POST] ${url} -> ${data}`);
    return JSON.stringify({ session_token: "fake_token", id: Math.floor(Math.random() * 1000) });
  };
  this.put = (url, data) => {
    console.log(`[HTTP PUT] ${url} -> ${data}`);
    return JSON.stringify({ id: Math.floor(Math.random() * 1000) });
  };
  this.getStatus = () => 200;
};

const value = JSON.stringify({
  alert_subject: "Test Alert",
  alert_message: "Ceci est un test",
  zabbix_url: "http://10.0.2.15/zabbix/",
  glpi_url: "http://192.168.100.10:8080/glpi/",
  glpi_token: "wmJVYCVS7Z8PKITcYmsuz1Bgf4ELyZeiM4PQBou5",
  glpi_app_token: "mHFkveLhhLou1sHYrb2lq2eDpwMUrVGNKibrnLNE",
  event_source: "0",
  event_value: "1",
  event_update_status: "0",
  trigger_id: 101,
  event_id: 202,
  http_proxy: ""
});
const CLogger = function(serviceName) {
    this.serviceName = serviceName;
    this.INFO = 4;
    this.WARN = 3;
    this.ERROR = 2;
    this.log = function(level, msg) {
        Zabbix.log(level, '[' + this.serviceName + '] ' + msg);
    };
};

// Gestion des occurrences et IDs via tags Zabbix
function getOccurrenceCount(params) {
    if (params.__glpi_occurrence_count) {
        return parseInt(params.__glpi_occurrence_count) + 1;
    }
    return 1;
}
function getGlpiTicketId(params) {
    if (params.__glpi_ticket_id) {
        return params.__glpi_ticket_id;
    }
    return null;
}
function getGlpiProblemId(params) {
    if (params.__glpi_problem_id) {
        return params.__glpi_problem_id;
    }
    return null;
}

// --- Validateur de paramètres complet ---
const CParamValidator = {
    isType: function(value, type) {
        if (type === 'array') return Array.isArray(value);
        if (type === 'integer') return this.isInteger(value);
        if (type === 'float') return this.isFloat(value);
        return typeof value === type;
    },
    isInteger: function(value) {
        return /^-?\d+$/.test(value) && !isNaN(parseInt(value));
    },
    isFloat: function(value) {
        return /^-?\d+\.\d+$/.test(value) && !isNaN(parseFloat(value));
    },
    isDefined: function(value) {
        return typeof value !== 'undefined';
    },
    isEmpty: function(value) {
        if (typeof value !== 'string') throw 'Value "' + value + '" must be a string to be checked for emptiness.';
        return value.trim() === '';
    },
    isMacroSet: function(value, macro) {
        if (this.isDefined(macro)) {
            return !new RegExp('^\\{' + macro + '\\}$').test(value);
        }
        return !(new RegExp('^\\{[$#]{0,1}[A-Z_\\.]+[:]{0,1}["]{0,1}.*["]{0,1}\\}$').test(value) || value === '*UNKNOWN*');
    },
    withinRange: function(value, min, max) {
        if (typeof value !== 'number') throw 'Value "' + value + '" must be a number to be checked for range.';
        if (this.isDefined(min) && value < min) return false;
        if (this.isDefined(max) && value > max) return false;
        return true;
    },
    inArray: function(value, array) {
        if (!Array.isArray(array)) throw 'The array must be an array to check the value for existing in it.';
        return array.indexOf(typeof value === 'string' ? value.toLowerCase() : value) !== -1;
    },
    ifMatch: function(value, regex) {
        return new RegExp(regex).test(value);
    },
    match: function(value, regex) {
        if (typeof value !== 'string') throw 'Value "' + value + '" must be a string to be matched with the regular expression.';
        return value.match(new RegExp(regex));
    },
    checkURL: function(value) {
        if (this.isEmpty(value)) throw 'URL value "' + value + '" must be a non-empty string.';
        if (!this.ifMatch(value, '^(http|https):\\/\\/.*')) throw 'URL value "' + value + '" must contain a schema.';
        return value.endsWith('/') ? value.slice(0, -1) : value;
    },
    check: function(key, rule, params) {
        if (!this.isDefined(rule.type)) throw 'Mandatory attribute "type" has not been defined for parameter "' + key + '".';
        if (!this.isDefined(params[key])) throw 'Checked parameter "' + key + '" was not found in the list of input parameters.';
        var value = params[key], error_message = null;
        switch (rule.type) {
            case 'string':
                if (typeof value !== 'string') throw 'Value "' + key + '" must be a string.';
                if (this.isEmpty(value)) error_message = 'Value "' + key + '" must be a non-empty string';
                if (this.isDefined(rule.len) && value.length < rule.len) error_message = 'Value "' + key + '" must be a string with a length > ' + rule.len;
                if (this.isDefined(rule.regex) && !this.ifMatch(value, rule.regex)) error_message = 'Value "' + key + '" must match the regular expression "' + rule.regex + '"';
                if (this.isDefined(rule.url) && rule.url === true) value = this.checkURL(value);
                break;
            case 'integer':
                if (!this.isInteger(value)) error_message = 'Value "' + key + '" must be an integer';
                value = parseInt(value);
                break;
            case 'float':
                if (!this.isFloat(value)) error_message = 'Value "' + key + '" must be a floating-point number';
                value = parseFloat(value);
                break;
            case 'boolean':
                if (this.inArray(value, ['1', 'true', 'yes', 'on'])) value = true;
                else if (this.inArray(value, ['0', 'false', 'no', 'off'])) value = false;
                else error_message = 'Value "' + key + '" must be a boolean-like.';
                break;
            case 'array':
                try { value = JSON.parse(value); } catch (error) { throw 'Value "' + key + '" contains invalid JSON.'; }
                if (!Array.isArray(value)) error_message = 'Value "' + key + '" must be an array.';
                break;
            case 'object':
                value = JSON.parse(value);
                if (typeof value !== 'object' || Array.isArray(value)) error_message = 'Value "' + key + '" must be an object.';
                break;
            default:
                throw 'Unexpected attribute type "' + rule.type + '" for value "' + key + '".';
        }
        params[key] = value;
        if (this.inArray(rule.type, ['integer', 'float']) && error_message === null && (this.isDefined(rule.min) || this.isDefined(rule.max)) && !this.withinRange(value, rule.min, rule.max)) {
            error_message = 'Value "' + key + '" must be a number ' + ((this.isDefined(rule.min) && this.isDefined(rule.max)) ? (rule.min + '..' + rule.max) : ((this.isDefined(rule.min)) ? '>' + rule.min : '<' + rule.max));
        }
        else if (this.isDefined(rule.array) && !this.inArray(value, rule.array)) {
            error_message = 'Value "' + key + '" must be in the array ' + JSON.stringify(rule.array);
        }
        else if (this.isDefined(rule.macro) && !this.isMacroSet(value.toString(), rule.macro)) {
            error_message = 'The macro ' + ((this.isDefined(rule.macro)) ? '{' + rule.macro + '} ' : ' ') + 'is not set';
        }
        if (error_message !== null) {
            if (this.isDefined(rule.default) && this.isType(rule.default, rule.type)) {
                params[key] = rule.default;
            }
            else {
                Zabbix.log(4, 'Default value for "' + key + '" must be a ' + rule.type + '. Skipped.');
                throw 'Incorrect value for variable "' + key + '". ' + error_message;
            }
        }
        return this;
    },
    validate: function(rules, params) {
        if (typeof params !== 'object' || Array.isArray(params)) throw 'Incorrect parameters value. The value must be an object.';
        for (var key in rules) {
            this.check(key, rules[key], params);
        }
    }
};

// -- Gestion requête HTTP pour Zabbix JS Webhook
const CHttpRequest = function(logger) {
    this.request = new HttpRequest();
    this.logger = logger || Zabbix;
    this.clearHeader = function() {
        this.request.clearHeader();
    };
    this.addHeaders = function(value) {
        var headers = [];
        if (typeof value === 'object' && value !== null) {
            if (!Array.isArray(value)) {
                Object.keys(value).forEach(function(key) {
                    headers.push(key + ': ' + value[key]);
                });
            } else {
                headers = value;
            }
        } else if (typeof value === 'string') {
            value.split('\r\n').forEach(function(header) {
                headers.push(header);
            });
        }
        for (var idx in headers) {
            this.request.addHeader(headers[idx]);
        }
    };
    this.setProxy = function(proxy) {
        this.request.setProxy(proxy);
    };
    this.plainRequest = function(method, url, data) {
        var resp = null;
        method = method.toLowerCase();
        this.logger.log(4, 'Sending ' + method + ' request:' + JSON.stringify(data));
        if (['get', 'post', 'put', 'patch', 'delete', 'trace'].indexOf(method) !== -1) {
            resp = this.request[method](url, data);
        } else if (['connect', 'head', 'options'].indexOf(method) !== -1) {
            resp = this.request[method](url);
        } else {
            throw 'Unexpected method. Method ' + method + ' is not supported.';
        }
        this.logger.log(4, 'Response has been received: ' + resp);
        return resp;
    };
    this.jsonRequest = function(method, url, data) {
        this.addHeaders('Content-Type: application/json');
        var resp = this.plainRequest(method, url, JSON.stringify(data));
        try {
            resp = JSON.parse(resp);
        } catch (error) {
            throw 'Failed to parse response: not well-formed JSON was received';
        }
        return resp;
    };
    this.getStatus = function() {
        return this.request.getStatus();
    }
};

// -- Helper URL pour problème Zabbix
const CWebhookHelper = {
    createProblemURL: function(event_source, zabbix_url, trigger_id, event_id) {
        if (event_source === '0') {
            return zabbix_url + '/tr_events.php?triggerid=' + trigger_id + '&eventid=' + event_id;
        } else if (event_source === '4') {
            return zabbix_url + '/zabbix.php?action=service.list';
        }
        return zabbix_url;
    }
};

const serviceLogName = 'GLPi Webhook',
    Logger = new CLogger(serviceLogName),
    GLPi = function(value) {
        try {
            params = JSON.parse(value);

            if (['0', '1', '2', '3', '4'].indexOf(params.event_source) === -1) {
                throw 'Incorrect "event_source" parameter given: ' + params.event_source + '.\nMust be 0-4.';
            }

            if (['0', '3', '4'].indexOf(params.event_source) !== -1 && ['0', '1'].indexOf(params.event_value) === -1) {
                throw 'Incorrect "event_value" parameter given: ' + params.event_value + '.\nMust be 0 or 1.';
            }

            if (['0', '3', '4'].indexOf(params.event_source) !== -1) {
                if (params.event_source === '1' && ['0', '1', '2', '3'].indexOf(params.event_value) === -1) {
                    throw 'Incorrect "event_value" parameter given: ' + params.event_value + '.\nMust be 0-3.';
                }
                if (params.event_source === '0' && ['0', '1'].indexOf(params.event_update_status) === -1) {
                    throw 'Incorrect "event_update_status" parameter given: ' + params.event_update_status + '.\nMust be 0 or 1.';
                }
                if (params.event_source === '4') {
                    if (['0', '1', '2', '3', '4', '5'].indexOf(params.event_update_nseverity) !== -1 && params.event_update_nseverity != params.event_nseverity) {
                        params.event_nseverity = params.event_update_nseverity;
                        params.event_severity = params.event_update_severity;
                        params.event_update_status = '1';
                    }
                }
            }

            this.runCallback = function(name, params) {
                if (typeof this[name] === 'function') {
                    return this[name].apply(this, [params]);
                }
            };

            this.handleEvent = function(source, event) {
                const alert = { source: source, event: event };
                return [
                    this.runCallback('on' + source + event, alert),
                    this.runCallback('on' + event, alert),
                    this.runCallback('onEvent', alert)
                ];
            };

            this.handleEventless = function(source) {
                const alert = { source: source, event: null };
                return [
                    this.runCallback('on' + source, alert),
                    this.runCallback('onEvent', alert)
                ];
            };

            this.run = function() {
                var results = [];
                if (typeof this.httpProxy === 'string' && this.httpProxy.trim() !== '') {
                    this.request.setProxy(this.httpProxy);
                }
                const types = { '0': 'Trigger', '1': 'Discovery', '2': 'Autoreg', '3': 'Internal', '4': 'Service' };

                if (['0', '3', '4'].indexOf(this.params.event_source) !== -1) {
                    var event = (this.params.event_update_status === '1')
                        ? 'Update'
                        : ((this.params.event_value === '1') ? 'Problem' : 'Resolve');

                    results = this.handleEvent(types[this.params.event_source], event);
                }
                else if (typeof types[this.params.event_source] !== 'undefined') {
                    results = this.handleEventless(types[this.params.event_source]);
                }
                else {
                    throw 'Unexpected "event_source": ' + this.params.event_source;
                }

                for (idx in results) {
                    if (typeof results[idx] !== 'undefined') {
                        return JSON.stringify(results[idx]);
                    }
                }
            };
            this.httpProxy = params.http_proxy;
            this.params = params;
            this.runCallback('onCheckParams', {});
        } catch (error) {
            throw 'Webhook processing failed: ' + error;
        }
    };

// -------------------- GLPI WEBHOOK METHODS --------------------
GLPi.prototype.onCheckParams = function () {
    CParamValidator.validate({
        alert_message: { type: 'string' },
        alert_subject: { type: 'string' },
        zabbix_url: { type: 'string', url: true },
        glpi_url: { type: 'string', url: true },
        glpi_token: { type: 'string' },
        glpi_app_token: { type: 'string' }
    }, this.params);

    if (this.params.event_source === '0') {
        CParamValidator.validate({ trigger_id: { type: 'integer' }, event_id: { type: 'integer' } }, this.params);
        this.params.zabbix_url = CWebhookHelper.createProblemURL(this.params.event_source, this.params.zabbix_url, this.params.trigger_id, this.params.event_id);
    }

    this.occurrence_count = getOccurrenceCount(this.params);
    this.glpi_ticket_id = getGlpiTicketId(this.params);
    this.glpi_problem_id = getGlpiProblemId(this.params);

    this.data = {
        input: {
            name: this.params.alert_subject,
            urgency: (this.params.event_nseverity = isNaN(Number(this.params.event_nseverity)) ? 2 : this.params.event_nseverity)
        }
    };

    this.dataFollowup = {
        input: {
            items_id: this.glpi_problem_id,
            itemtype: 'Problem',
            content: this.params.alert_message + '<br> <a href=' + this.params.zabbix_url + '>Lien vers le problème Zabbix</a>',
        }
    };

    this.result = { tags: {} };
};

GLPi.prototype.getAuthToken = function () {
    this.request.addHeaders([
        'Authorization: user_token ' + this.params.glpi_token,
        'App-Token: ' + this.params.glpi_app_token
    ]);
    var response = this.request.jsonRequest('post', this.params.glpi_url + '/apirest.php/initSession');
    if ((this.request.getStatus() !== 200 && this.request.getStatus() !== 201)) {
        Logger.log(Logger.INFO, 'HTTP code: ' + this.request.getStatus());
        if (CParamValidator.isType(response.description, 'string')) throw response.description;
        else {
            Logger.log(Logger.INFO, 'Request not successful. Received response: ' + JSON.stringify(response));
            throw 'Unknown INFO. Check debug log for more information.';
        }
    }
    if (!CParamValidator.isType(response.session_token, 'string') || CParamValidator.isEmpty(response.session_token)) {
        Logger.log(Logger.INFO, 'Check getting GLPi sessionToken: ' + response.session_token);
        throw 'Required GLPi sessionToken is not received.';
    }
    return response.session_token;
};

GLPi.prototype.sendRequest = function (method, path, data) {
    this.request.clearHeader();
    this.request.addHeaders([
        'Session-Token: ' + this.params.authToken,
        'App-Token: ' + this.params.glpi_app_token
    ]);
    var response = this.request.jsonRequest(method, this.params.glpi_url + path, data);

    if ((this.request.getStatus() !== 200 && this.request.getStatus() !== 201)) {
        Logger.log(Logger.INFO, 'HTTP code: ' + this.request.getStatus());
        if (CParamValidator.isType(response.description, 'string')) throw response.description;
        else {
            Logger.log(Logger.INFO, 'Request not successful. Received response: ' + JSON.stringify(response));
            throw 'Unknown INFO. Check debug log for more information.';
        }
    }
    return response;
};

GLPi.prototype.createTicket = function () {
    this.data.input.content = this.params.alert_message + '<br> <a href=' + this.params.zabbix_url + '>Lien vers le problème Zabbix</a>';
    var response = this.sendRequest('post', '/apirest.php/Ticket/', this.data);
    if (!CParamValidator.isDefined(response.id)) throw 'Cannot create GLPi ticket. Check debug log for more information.';
    return response.id;
};

GLPi.prototype.createProblem = function (status) {
    this.data.input.content = this.params.alert_message + '<br> <a href=' + this.params.zabbix_url + '>Lien vers le problème Zabbix</a>';
    if (this.glpi_ticket_id) this.data.input.tickets_id = this.glpi_ticket_id;
    if (CParamValidator.isDefined(status)) this.data.input.status = status;
    var response = this.sendRequest('post', '/apirest.php/Problem/', this.data);
    if (!CParamValidator.isDefined(response.id)) throw 'Cannot create GLPi problem. Check debug log for more information.';
    return response.id;
};

GLPi.prototype.updateProblem = function (status) {
    if (!CParamValidator.isDefined(this.glpi_problem_id)) throw 'glpi_problem_id not defined';
    this.data.id = this.glpi_problem_id;
    if (CParamValidator.isDefined(status)) this.data.input.status = status;
    this.sendRequest('put', '/apirest.php/Problem/' + this.glpi_problem_id, this.data);
    this.sendRequest('post', '/apirest.php/Problem/' + this.glpi_problem_id + '/ITILFollowup', this.dataFollowup);
};

GLPi.prototype.onProblem = function (alert) {
    Logger.log(Logger.INFO, 'Source: ' + alert.source + '; Event: ' + alert.event);
    // 1ère occurrence : créer un ticket
    if (this.occurrence_count === 1) {
        const ticket_id = this.createTicket();
        this.result.tags.__glpi_ticket_id = ticket_id;
        this.result.tags.__glpi_occurrence_count = 1;
        Logger.log(Logger.INFO, 'Ticket GLPI créé: ' + ticket_id);
    }
    // 3e occurrence : créer un problème lié au ticket
    else if (this.occurrence_count === 3) {
        if (!this.glpi_ticket_id) throw 'Impossible de retrouver le ticket GLPI pour créer le problème lié.';
        const problem_id = this.createProblem(1);
        this.result.tags.__glpi_problem_id = problem_id;
        this.result.tags.__glpi_occurrence_count = 3;
        Logger.log(Logger.INFO, 'Problème GLPI créé: ' + problem_id);
    } else {
        // Incrémentation pour suivi
        this.result.tags.__glpi_occurrence_count = this.occurrence_count;
        if (this.glpi_ticket_id) this.result.tags.__glpi_ticket_id = this.glpi_ticket_id;
        Logger.log(Logger.INFO, 'Aucune action GLPI, occurrence incrémentée: ' + this.occurrence_count);
    }
    return this.result;
};

GLPi.prototype.onUpdate = function (alert) {
    Logger.log(Logger.INFO, 'Source: ' + alert.source + '; Event: ' + alert.event);
    this.updateProblem();
    return this.result;
};

GLPi.prototype.onResolve = function (alert) {
    Logger.log(Logger.INFO, 'Source: ' + alert.source + '; Event: ' + alert.event);
    this.updateProblem(5);
    return this.result;
};

try {
    var hook = new GLPi(value);
    hook.request = new CHttpRequest(Logger);
    hook.params.authToken = hook.getAuthToken();
    const result = hook.run();
    console.log("=== RESULT ===");
    console.log(result);
} catch (error) {
    Logger.log(Logger.WARN, 'notification failed: ' + error);
    throw 'Sending failed: ' + error;
}
