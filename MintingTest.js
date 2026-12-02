ScriptAPI.register('Devils Minting Resource Balancer', true, 'ixfuryanix (Devilicious#9733)', 'nl.tribalwars@coma.innogames.de');

const COIN_COST = { wood: 28000, stone: 30000, iron: 25000, total: 83000 };

String.prototype.toCoord = function (objectified) {
    const c = this.match(/\d{1,3}\|\d{1,3}/g)?.pop();
    if (!c) return null;
    if (objectified) {
        const [x, y] = c.split('|');
        return { x: x, y: y, full: c };
    }
    return c;
};
String.prototype.toNumber = function () {
    return Number(this.trim().replace(/\./g, ''));
};
const groupToBalance = game_data.group_id;

if (window.location.href.indexOf(`&screen=overview_villages&mode=prod&page=-1&group=${groupToBalance}`) < 0) {
    window.location.assign(`${game_data.link_base_pure}overview_villages&mode=prod&page=-1&group=${groupToBalance}`);
} else {
    if (typeof window.twLib === 'undefined') {
        window.twLib = {
            queues: null,
            init: function () {
                if (this.queues === null) {
                    this.queues = this.queueLib.createQueues(5);
                }
            },
            queueLib: {
                maxAttempts: 3,
                Item: function (action, arg, promise = null) {
                    this.action = action;
                    this.arguments = arg;
                    this.promise = promise;
                    this.attempts = 0;
                },
                Queue: function () {
                    this.list = [];
                    this.working = false;
                    this.length = 0;

                    this.doNext = function () {
                        let item = this.dequeue();
                        let self = this;

                        if (item.action === 'openWindow') {
                            window.open(...item.arguments).addEventListener('DOMContentLoaded', function () {
                                self.start();
                            });
                        } else {
                            $[item.action](...item.arguments).done(function () {
                                item.promise.resolve.apply(null, arguments);
                                self.start();
                            }).fail(function () {
                                item.attempts += 1;
                                if (item.attempts < twLib.queueLib.maxAttempts) {
                                    self.enqueue(item, true);
                                } else {
                                    item.promise.reject.apply(null, arguments);
                                }

                                self.start();
                            });
                        }
                    };

                    this.start = function () {
                        if (this.length) {
                            this.working = true;
                            this.doNext();
                        } else {
                            this.working = false;
                        }
                    };

                    this.dequeue = function () {
                        this.length -= 1;
                        return this.list.shift();
                    };

                    this.enqueue = function (item, front = false) {
                        (front) ? this.list.unshift(item) : this.list.push(item);
                        this.length += 1;

                        if (!this.working) {
                            this.start();
                        }
                    };
                },
                createQueues: function (amount) {
                    let arr = [];

                    for (let i = 0; i < amount; i++) {
                        arr[i] = new twLib.queueLib.Queue();
                    }

                    return arr;
                },
                addItem: function (item) {
                    let leastBusyQueue = twLib.queues.map(q => q.length).reduce((next, curr) => (curr < next) ? curr : next, 0);
                    twLib.queues[leastBusyQueue].enqueue(item);
                },
                orchestrator: function (type, arg) {
                    let promise = $.Deferred();
                    let item = new twLib.queueLib.Item(type, arg, promise);

                    twLib.queueLib.addItem(item);

                    return promise;
                }
            },
            ajax: function () {
                return twLib.queueLib.orchestrator('ajax', arguments);
            },
            get: function () {
                return twLib.queueLib.orchestrator('get', arguments);
            },
            post: function () {
                return twLib.queueLib.orchestrator('post', arguments);
            },
            openWindow: function () {
                let item = new twLib.queueLib.Item('openWindow', arguments);

                twLib.queueLib.addItem(item);
            }
        };

        twLib.init();
    }

    class Resource {
        constructor(wood, stone, iron) {
            return {
                'wood': wood,
                'stone': stone,
                'iron': iron,
                'total': wood + stone + iron
            };
        }
    }

    class IncomingResourceVillage {
        constructor(row) {
            this.coordinates = $(row).find('td:eq(4) a').text().toCoord(true);
            this.id = Number($(row).find('td:eq(4) a').attr('href').match(/id=(\d+)/).pop());
            this.resources = new Resource(
                this.getResource(row, '.wood'),
                this.getResource(row, '.stone'),
                this.getResource(row, '.iron')
            );
        }

        getResource(row, clazz) {
            return $(row).find(`${clazz}`).parent().text().toNumber() || $(row).find(`${clazz}`).text().toNumber();
        }
    }

    class TribalWarsVillage {
        targetVillage = undefined;
        resources = new Resource(0, 0, 0);
        resourcesToSend = new Resource(0, 0, 0);
        resourcesIncoming = new Resource(0, 0, 0);
        averageResourcesNextGroup = new Resource(0, 0, 0);
        distanceToMint = 0;
        distanceGroupIndex = 0;

        constructor(row) {
            const coord = $(row).find('td:eq(1)').text().toCoord(true);
            if (!coord) return null;
            this.coordinates = coord;
            const href = $(row).find('td:eq(1) a').attr('href') || '';
            this.id = Number((href.match(/village=(\d+)/) || [0, 0]).pop());
            this.name = $(row).find('td:eq(1) a span').text().trim() || $(row).find('td:eq(1)').text().trim();
            const [availableMerchants, totalMerchants] = $(row).find('td:eq(5)').text().split('/');
            this.tradingCapacity = Number(availableMerchants) * 1000 || 0;
            this.merchants = Number(totalMerchants) || 0;
            this.maxStorage = Number($(row).find('td:eq(4)').text().toNumber()) || 0;
            this.resources = new Resource(
                $(row).find('.wood').text().toNumber(),
                $(row).find('.stone').text().toNumber(),
                $(row).find('.iron').text().toNumber()
            );
        }

        setTargetVillage(targetVillage) {
            this.targetVillage = targetVillage;
            this.resourcesToSend = new Resource(
                calculateResource(this, 'wood'),
                calculateResource(this, 'stone'),
                calculateResource(this, 'iron')
            );
        }

        setCoinTargetVillage(targetVillage) {
            this.targetVillage = targetVillage;
            this.resourcesToSend = calculateCoinResources(this);
        }

        setAverageResourcesTargetGroup(averageResourcesNextGroup, villages, shouldBalanceAllResourcesToAveragePerGroup) {
            if (shouldBalanceAllResourcesToAveragePerGroup && settings.balanceResourcesToAveragePerNextGroup) {
                this.averageResourcesNextGroup = new Resource(
                    Number((averageResourcesNextGroup.wood / villages).toFixed(0)),
                    Number((averageResourcesNextGroup.stone / villages).toFixed(0)),
                    Number((averageResourcesNextGroup.iron / villages).toFixed(0))
                );
            } else {
                this.averageResourcesNextGroup = new Resource(
                    settings.margin * this.targetVillage.maxStorage,
                    settings.margin * this.targetVillage.maxStorage,
                    settings.margin * this.targetVillage.maxStorage
                );
            }
        }

        get distanceToTarget() {
            return this.targetVillage ? distance(this.coordinates, this.targetVillage.coordinates).toFixed(3) : -1;
        }

        calculateTargetNewTotalResource(resource, initialResource) {
            return this.targetVillage
                ? initialResource + this.targetVillage.resources[resource] + (this.targetVillage.resourcesIncoming[resource] || 0)
                : 0;
        }

        movements(resource) {
            return `<span style="color: red">-${Format.number(this.resourcesToSend[resource])}</span> <span style="color: green">+ ${Format.number(this.resourcesIncoming[resource])}</span>`;
        }
    }

    let settings = {
        version: 'v1.2',
        margin: 0.8,
        minimumResourceToSend: 5000,
        maximumDistanceMerchant: 40,
        groupDivider: 10.0,
        ratio: new Resource(33.5, 36.1, 30.1),
        balancingMethod: 'default',
        debugEnabled: false,
        mintingVillages: {},
        balanceResourcesToAveragePerNextGroup: false
    };

    const groupBy = (array, keyFunc) => {
        let r = {};
        array.forEach((x) => {
            let y = keyFunc(x);
            r[y] = (r[y] || []).concat(x);
        });
        return Object.keys(r).map((y) => r[y]);
    };
    const distance = (origin, target) => Math.sqrt(Math.pow(origin.x - target.x, 2) + Math.pow(origin.y - target.y, 2));
    const sortByTradingCapacity = (a, b) => (b.tradingCapacity * b.resources.total) - (a.tradingCapacity * a.resources.total);
    const sortByTotalResources = (a, b) => {
        const freeA = (3 * a.maxStorage) - (a.resources.total + (a.resourcesIncoming?.total || 0));
        const freeB = (3 * b.maxStorage) - (b.resources.total + (b.resourcesIncoming?.total || 0));
        return freeB - freeA;
    };

    const calculateResource = (village, resource) => {
        let resourceToSend = parseInt((village.tradingCapacity) * (settings.ratio[resource] / 100), 10);
        if (settings.balancingMethod === 'default') {
            resourceToSend = village.resources.total > 0
                ? parseInt((village.resources[resource] / village.resources.total) * village.tradingCapacity, 10)
                : 0;
        }
        resourceToSend = resourceToSend > village.resources[resource] ? village.resources[resource] : resourceToSend;
        return resourceToSend < settings.minimumResourceToSend ? 0 : resourceToSend;
    };

    const calculateCoinResources = (village) => {
        const coinsByMerchants = village.tradingCapacity / COIN_COST.total;
        const coinsByResources = Math.min(
            village.resources.wood / COIN_COST.wood,
            village.resources.stone / COIN_COST.stone,
            village.resources.iron / COIN_COST.iron
        );
        const coinUnits = Math.max(0, Math.min(coinsByMerchants, coinsByResources));

        const wood = Math.floor(coinUnits * COIN_COST.wood);
        const stone = Math.floor(coinUnits * COIN_COST.stone);
        const iron = Math.floor(coinUnits * COIN_COST.iron);

        if ((wood + stone + iron) < settings.minimumResourceToSend) {
            return new Resource(0, 0, 0);
        }
        return new Resource(wood, stone, iron);
    };

    const getAvailableTargetCapacity = (targetVillage, resource) => {
        const capLimit = (targetVillage.maxStorage || 0) * (settings.margin ?? 0.8);
        const current = (targetVillage.resources[resource] || 0) + (targetVillage.resourcesIncoming?.[resource] || 0);
        return Math.max(0, Math.floor(capLimit - current));
    };

    const getVillagesSortedByMintDistance = (villages, mintCoord) => {
        if (!mintCoord || mintCoord.x === undefined || mintCoord.y === undefined) {
            return [...villages];
        }

        return [...villages]
            .filter((v) => v && v.coordinates)
            .map((v) => {
                v.distanceToMint = distance(v.coordinates, mintCoord);
                return v;
            })
            .sort((a, b) => b.distanceToMint - a.distanceToMint);
    };

    const buildDistanceGroups = (sortedVillages, chunkSize = 10) => {
        const size = Math.max(1, parseInt(chunkSize, 10) || 10);
        const groups = [];

        for (let i = 0; i < sortedVillages.length; i += size) {
            const ringIndex = groups.length;
            const chunk = sortedVillages.slice(i, i + size).map((village) => {
                village.distanceGroupIndex = ringIndex;
                return village;
            });
            groups.push(chunk);
        }

        return groups;
    };

    const assignRelayTargets = (villages, mintCoord, maxDistance) => {
        const maxDist = Number.isFinite(Number(maxDistance)) ? Number(maxDistance) : 40;
        const sortedVillages = getVillagesSortedByMintDistance(villages, mintCoord);
        const groups = buildDistanceGroups(sortedVillages, settings.groupDivider || 10);

        sortedVillages.forEach((v) => {
            v.targetVillage = undefined;
            v.resourcesToSend = new Resource(0, 0, 0);
        });

        if (groups.length === 0) return [];

        for (let i = 0; i < groups.length - 1; i++) {
            const sourceGroup = [...groups[i]].sort(sortByTradingCapacity);
            const candidateTargets = [...groups[i + 1]].sort(sortByTotalResources);

            sourceGroup.forEach((sender) => {
                if (sender.tradingCapacity <= 0 || sender.resources.total <= 0) return;

                const bestTarget = candidateTargets.find((target) => {
                    if (target.id === sender.id) return false;
                    const dist = distance(sender.coordinates, target.coordinates);
                    if (dist > maxDist) return false;
                    return getAvailableTargetCapacity(target, 'wood') > 0
                        || getAvailableTargetCapacity(target, 'stone') > 0
                        || getAvailableTargetCapacity(target, 'iron') > 0;
                });

                if (!bestTarget) return;

                sender.targetVillage = bestTarget;
                const rawSend = new Resource(
                    calculateResource(sender, 'wood'),
                    calculateResource(sender, 'stone'),
                    calculateResource(sender, 'iron')
                );

                const cappedSend = new Resource(
                    Math.min(rawSend.wood, getAvailableTargetCapacity(bestTarget, 'wood')),
                    Math.min(rawSend.stone, getAvailableTargetCapacity(bestTarget, 'stone')),
                    Math.min(rawSend.iron, getAvailableTargetCapacity(bestTarget, 'iron'))
                );

                const totalCapped = cappedSend.wood + cappedSend.stone + cappedSend.iron;
                if (totalCapped < settings.minimumResourceToSend) {
                    sender.targetVillage = undefined;
                    sender.resourcesToSend = new Resource(0, 0, 0);
                    return;
                }

                sender.resourcesToSend = cappedSend;
                ['wood', 'stone', 'iron'].forEach((res) => {
                    bestTarget.resourcesIncoming[res] = (bestTarget.resourcesIncoming[res] || 0) + cappedSend[res];
                });
                bestTarget.resourcesIncoming.total =
                    (bestTarget.resourcesIncoming.wood || 0)
                    + (bestTarget.resourcesIncoming.stone || 0)
                    + (bestTarget.resourcesIncoming.iron || 0);
            });
        }

        const innerGroup = [...groups[groups.length - 1]].sort(sortByTradingCapacity);
        const mintVillageObj = villages.find((v) => v.coordinates && mintCoord && v.coordinates.full === mintCoord.full)
            || (mintCoord ? {
                id: -1,
                name: `Mint (${mintCoord.full})`,
                coordinates: mintCoord,
                maxStorage: Infinity,
                resources: new Resource(0, 0, 0),
                resourcesIncoming: new Resource(0, 0, 0)
            } : null);

        if (mintVillageObj) {
            innerGroup.forEach((sender) => {
                if (mintCoord && sender.coordinates.full === mintCoord.full) return;
                const distToMint = distance(sender.coordinates, mintCoord);
                if (distToMint > maxDist) return;

                sender.setCoinTargetVillage(mintVillageObj);
                if (sender.resourcesToSend.total <= 0) {
                    sender.targetVillage = undefined;
                }
            });
        }

        return sortedVillages.filter((v) => v.targetVillage && v.resourcesToSend.total > 0);
    };

    const formatTimes = (d, bold = false) => {
        const pad = (num, size) => ('000' + num).slice(size * -1);

        let formattedTime = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + (d.getDate())).slice(-2) + " " + ("0" + (d.getHours())).slice(-2) + ":" + ("0" + (d.getMinutes())).slice(-2) + ":" + ("0" + (d.getSeconds())).slice(-2) + "." + pad(d.getMilliseconds(), 3);
        return bold ? formattedTime.replace(/\d+:\d+:\d+.\d+/, '[b]$&[/b]') : formattedTime;
    };

    const enoughResources = (resources) => resources.wood > 0 || resources.stone > 0 || resources.iron > 0;
    const getIncomingResources = () => twLib.get({ url: `${game_data.link_base_pure}overview_villages&mode=trader&type=inc&group=${groupToBalance}&page=-1` });
    const sumResources = (sum, arr) => ['wood', 'stone', 'iron'].forEach((r) => sum[r] += arr.resources[r]);
    const sumResourcesToSend = (sum, arr) => ['wood', 'stone', 'iron'].forEach((r) => sum[r] += arr.resourcesToSend[r]);
    const calculateTotalResources = (villages) => {
        return villages.reduce((sum, arr) => {
            sumResources(sum, arr);
            return sum;
        }, new Resource(0, 0, 0));
    };

    const loadSettings = () => {
        const stored = JSON.parse(localStorage.getItem('mintingBalancer_settings') || '{}');
        settings = $.extend(true, settings, stored || {});
        const parsedMin = parseInt(settings.minimumResourceToSend, 10);
        settings.minimumResourceToSend = Number.isFinite(parsedMin) && parsedMin >= 0 ? parsedMin : 5000;
        if (settings.mintingVillages[groupToBalance] === undefined) settings.mintingVillages[groupToBalance] = {};
        localStorage.setItem('mintingBalancer_settings', JSON.stringify(settings));
    };

    const saveSettings = () => {
        settings.mintingVillages[groupToBalance] = $('#mintingBalancer_village').val().toCoord(true);
        settings.margin = parseFloat($('#mintingBalancer_margin').val());
        settings.maximumDistanceMerchant = parseInt($('#mintingBalancer_maximumDistanceMerchant').val(), 10);
        settings.minimumResourceToSend = parseInt($('#mintingBalancer_minimumToSend').val(), 10) || 5000;
        settings.groupDivider = parseInt($('#mintingBalancer_groupDivider').val(), 10) || 10;
        settings.balancingMethod = $('input[name="mintingBalancer_method"]:checked').data('method') || 'default';
        settings.balanceResourcesToAveragePerNextGroup = $('#mintingBalancer_balanceToAvgNextGroup').is(':checked');
        localStorage.setItem('mintingBalancer_settings', JSON.stringify(settings));
    };

    const collectVillages = () => {
        const rows = $('#production_table .row_a, #production_table .row_b').toArray();
        return rows.map((row) => new TribalWarsVillage(row)).filter((v) => v && v.coordinates);
    };

    const renderPlanPreview = (plannedTransfers) => {
        const rowsHtml = plannedTransfers.map((v) => `
            <tr>
                <td><a href="${game_data.link_base_pure}overview&village=${v.id}" target="_blank">${v.name} (${v.coordinates.full})</a></td>
                <td>Groep ${v.distanceGroupIndex} -> ${v.targetVillage.name} (${v.targetVillage.coordinates.full})</td>
                <td>${Number(v.distanceToTarget).toFixed(1)}</td>
                <td>${v.movements('wood')}</td>
                <td>${v.movements('stone')}</td>
                <td>${v.movements('iron')}</td>
            </tr>
        `).join('');

        Dialog.show('mintingBalancer_plan', `
            <div style="min-width: 720px; max-height: 520px; overflow-y: auto;">
                <p><b>Geplande zendingen (${plannedTransfers.length})</b></p>
                <table class="vis" style="width: 100%;">
                    <tr>
                        <th>Van dorp</th>
                        <th>Naar doel</th>
                        <th>Afstand</th>
                        <th>Hout</th>
                        <th>Leem</th>
                        <th>Ijzer</th>
                    </tr>
                    ${rowsHtml || '<tr><td colspan="6">Geen geldige zendingen gevonden binnen de huidige instellingen.</td></tr>'}
                </table>
            </div>
        `);
    };

    const buildMainDialog = () => {
        const safeMin = Number.isFinite(Number(settings.minimumResourceToSend)) ? Number(settings.minimumResourceToSend) : 5000;
        const safeMaxDist = Number.isFinite(Number(settings.maximumDistanceMerchant)) ? Number(settings.maximumDistanceMerchant) : 40;
        const safeMargin = Number.isFinite(Number(settings.margin)) ? Number(settings.margin) : 0.8;
        const safeDivider = Number.isFinite(Number(settings.groupDivider)) ? Number(settings.groupDivider) : 10;
        const villageCoord = settings.mintingVillages[groupToBalance]?.full || '';

        Dialog.show('mintingBalancer_dialog', `
            <div style="min-width: 360px;">
                <p><b>Minting Resource Balancer</b></p>
                <table class="vis" style="width: 100%;">
                    <tr>
                        <td>Minting village:</td>
                        <td><input id="mintingBalancer_village" type="text" value="${villageCoord}" placeholder="xxx|yyy"></td>
                    </tr>
                    <tr>
                        <td>Storage margin:</td>
                        <td><input id="mintingBalancer_margin" type="number" value="${safeMargin}" min="0" max="1" step="0.1"></td>
                    </tr>
                    <tr>
                        <td>Max merchant distance:</td>
                        <td><input id="mintingBalancer_maximumDistanceMerchant" type="number" value="${safeMaxDist}" min="0" max="100" step="1"></td>
                    </tr>
                    <tr>
                        <td>Groepsgrootte (ringen):</td>
                        <td><input id="mintingBalancer_groupDivider" type="number" value="${safeDivider}" min="1" max="200" step="1"></td>
                    </tr>
                    <tr>
                        <td>Minimum GS verzonden:</td>
                        <td><input id="mintingBalancer_minimumToSend" type="number" value="${safeMin}" min="0"></td>
                    </tr>
                    <tr>
                        <td>Balance to avg next group:</td>
                        <td><input id="mintingBalancer_balanceToAvgNextGroup" type="checkbox" ${settings.balanceResourcesToAveragePerNextGroup ? 'checked' : ''}></td>
                    </tr>
                </table>
                <div style="margin-top: 10px;">
                    <input id="mintingBalancer_generate" type="button" class="btn" value="Generate">
                </div>
            </div>
        `);

        $('#mintingBalancer_minimumToSend').val(safeMin);
        $('#mintingBalancer_generate').off('click').on('click', () => {
            saveSettings();
            const villages = collectVillages();
            const mintCoord = settings.mintingVillages[groupToBalance];
            const planned = assignRelayTargets(villages, mintCoord, settings.maximumDistanceMerchant);
            renderPlanPreview(planned);
        });
    };

    loadSettings();
    buildMainDialog();
}
