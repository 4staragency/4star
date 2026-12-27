// 4WOS yayın motoru — Faz 1. Mock PUBG Simülatörü (spec madde 33). Gerçek
// PCOB verisi olmadan sistemi uçtan uca test etmek için var — maça ÖNCEDEN
// eklenmiş (POST /matches/:id/teams, /players — normal admin akışı) gerçek
// takım/oyuncular üzerinde otomatik kill/circle/placement üretir, WWCD ile
// biter. Sahte Team/oyuncu YARATMAZ (Team FK zorunlu) — sadece mevcut maç
// kadrosunu oynatır.
const BaseAdapter = require("./baseAdapter");
const prisma = require("../prisma");

const DEFAULT_TICK_MS = 4000;

class MockAdapter extends BaseAdapter {
  constructor(opts) {
    super(opts);
    this.tickMs = this.config.tickMs && this.config.tickMs >= 500 ? this.config.tickMs : DEFAULT_TICK_MS;
    this.interval = null;
    this.tickCount = 0;
    this.circleStage = 1;
    this.nextPlacement = undefined; // ilk tick'te takım sayısına göre set edilir
    this.resolved = false;
  }

  async connect() {
    this.status = "CONNECTED";
    this.isPaused = false;
    if (this.interval) clearInterval(this.interval);
    this.interval = setInterval(() => {
      this.tick().catch((e) => this.emit("error", e));
    }, this.tickMs);
  }

  async disconnect() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    this.status = "DISCONNECTED";
  }

  async pause() {
    this.isPaused = true;
    this.status = "DEGRADED";
  }

  async resume() {
    this.isPaused = false;
    this.status = "CONNECTED";
  }

  // Testlerde gerçek setInterval zamanlamasına bağlı kalmamak için dışarıdan
  // doğrudan çağrılabilir (adapterManager de setInterval içinden aynısını çağırır).
  async tick() {
    if (this.isPaused || this.resolved) return null;

    const match = await prisma.broadcastMatch.findUnique({
      where: { id: this.broadcastMatchId },
      include: { teams: { include: { players: true } } },
    });
    if (!match) {
      await this.disconnect();
      return null;
    }

    if (this.nextPlacement === undefined) this.nextPlacement = match.teams.length;

    const aliveTeams = match.teams.filter(
      (t) => !t.isEliminated && t.players.some((p) => p.aliveStatus === "ALIVE")
    );

    if (aliveTeams.length <= 1) {
      if (aliveTeams.length === 1) {
        const winner = aliveTeams[0];
        this.emitEvent("PLACEMENT", { teamId: winner.id, placement: 1 });
        this.emitEvent("MATCH_RESULT_RECEIVED", { winnerMatchTeamId: winner.id });
      }
      this.resolved = true;
      await this.disconnect();
      return { resolved: true };
    }

    const killerTeam = aliveTeams[Math.floor(Math.random() * aliveTeams.length)];
    const killerAlive = killerTeam.players.filter((p) => p.aliveStatus === "ALIVE");
    const victimCandidates = aliveTeams.filter((t) => t.id !== killerTeam.id);
    const victimTeam = victimCandidates[Math.floor(Math.random() * victimCandidates.length)];
    const victimAlive = victimTeam.players.filter((p) => p.aliveStatus === "ALIVE");
    const killer = killerAlive[Math.floor(Math.random() * killerAlive.length)];
    const victim = victimAlive[Math.floor(Math.random() * victimAlive.length)];
    if (!killer || !victim) return null;

    this.emitEvent("KILL", {
      killerTeamId: killerTeam.id,
      killerPlayerId: killer.id,
      victimTeamId: victimTeam.id,
      victimPlayerId: victim.id,
    });

    this.tickCount += 1;
    if (this.tickCount % 4 === 0) {
      this.circleStage += 1;
      this.emitEvent("CIRCLE_CHANGED", {
        stageNumber: this.circleStage,
        centerX: Math.round(Math.random() * 100) / 100,
        centerY: Math.round(Math.random() * 100) / 100,
        radius: Math.max(0.05, Math.round((1 - this.circleStage * 0.08) * 100) / 100),
      });
    }

    const remainingVictimAlive = victimAlive.length - 1;
    if (remainingVictimAlive <= 0) {
      this.emitEvent("TEAM_ELIMINATED", { teamId: victimTeam.id });
      const placement = this.nextPlacement;
      this.nextPlacement -= 1;
      this.emitEvent("PLACEMENT", { teamId: victimTeam.id, placement });
    }

    return { killerTeamId: killerTeam.id, victimTeamId: victimTeam.id };
  }
}

module.exports = MockAdapter;
