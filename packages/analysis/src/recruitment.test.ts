import { describe, expect, it } from "vitest";
import { assessRecruitment, plainDescription } from "./recruitment";

const busy = { joined30: 4, joined60: 6, joined90: 9, freshJoins90: 2 };
const none = { joined30: 0, joined60: 0, joined90: 0, freshJoins90: 0 };
const trickle = { joined30: 1, joined60: 1, joined90: 1, freshJoins90: 1 };

describe("plainDescription", () => {
  it("strips EVE markup and decodes python-escaped literals", () => {
    expect(plainDescription(`u'<font size="12">\\u041d\\u0430\\u0431\\u043e\\u0440<br>open</font>'`)).toBe(
      "Набор\nopen",
    );
    expect(plainDescription("A &amp; B<br><br><br>C")).toBe("A & B\n\nC");
  });
});

describe("assessRecruitment", () => {
  it("reads open recruitment, requirements and contacts", () => {
    const r = assessRecruitment(
      `We are looking for competent PVP Pilots around 5 million SP. EU TZ, German speaking.<br><br>` +
        `Join "Sheldon Public" or convo <a href="showinfo:1376//1328462411">spode</a>. ` +
        `Discord: discord.gg/abc123`,
      busy,
    );
    expect(r.status).toBe("open");
    expect(r.stated).toBe("open");
    expect(r.minSpMillions).toBe(5);
    expect(r.timezones).toEqual(["EU TZ"]);
    expect(r.focus).toContain("PvP");
    expect(r.languages).toContain("German");
    expect(r.links).toEqual(
      expect.arrayContaining([
        { kind: "character", label: "spode", target: "1328462411" },
        { kind: "discord", label: "discord.gg/abc123", target: "https://discord.gg/abc123" },
        { kind: "channel", label: "Sheldon Public", target: "" },
      ]),
    );
    expect(r.excerpt.length).toBeGreaterThan(0);
  });

  it("closed wins over the word 'recruitment'", () => {
    const r = assessRecruitment("Recruitment: Invite Only/Vouch.", busy);
    expect(r.status).toBe("closed");
    expect(r.evidence).toContain("Invite Only");
    expect(assessRecruitment("Closed recruiting.", none).status).toBe("closed");
    expect(assessRecruitment("We are not currently recruiting.", busy).status).toBe("closed");
    expect(assessRecruitment("Not accepting new members at the moment!", busy).status).toBe("closed");
    expect(assessRecruitment("Recruitment is not open.", busy).status).toBe("closed");
    expect(assessRecruitment("Recruitment Status: OPEN", busy).status).toBe("open");
  });

  it("separates an advert nobody answers from a silent corp that takes members", () => {
    expect(assessRecruitment("Now recruiting miners!", none).status).toBe("advertised");
    expect(assessRecruitment("Mission running in high sec.", busy).status).toBe("intake");
    expect(assessRecruitment(null, none).status).toBe("quiet");
  });

  it("needs a handful of joins, or an advert, before calling a silent corp open", () => {
    expect(assessRecruitment(null, trickle).status).toBe("quiet");
    expect(assessRecruitment(null, { ...trickle, joined60: 4 }).status).toBe("quiet");
    expect(assessRecruitment(null, { ...trickle, joined60: 5 }).status).toBe("intake");
    expect(assessRecruitment(null, { ...trickle, forumAd: true }).status).toBe("open");
    expect(assessRecruitment(null, { ...none, forumAd: true }).status).toBe("advertised");
    expect(assessRecruitment("Recruitment closed.", { ...busy, forumAd: true }).status).toBe("closed");
  });

  it("does not read SP out of unrelated numbers", () => {
    expect(assessRecruitment("Founded in 2015 with 300 pilots", busy).minSpMillions).toBeNull();
    expect(assessRecruitment("Min 20mil SP, ideally 5000000 SP", busy).minSpMillions).toBe(5);
  });
});
