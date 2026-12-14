#!/usr/bin/env python3
"""
db_meet — conversion d'un cahier transcrit (fichier data.py) en fichier d'import JSON.

    python3 outils/convertir_cahier.py chemin/vers/data.py sortie.json

Le fichier data.py contient les données réelles d'une association : il ne doit JAMAIS
être placé dans ce dépôt public, pas plus que le JSON produit. Gardez-les dans un
dossier privé, puis importez le JSON depuis Paramètres → Import et sauvegarde.

Structure attendue de data.py (listes Python) :
  MEMBRES      (id, nom, appellation, catégorie, foyer, remarque)
  REUNIONS     (id, date ISO, hôte, heure de fin, photos, remarque)
  C[reunion]   (membre, plat, secours, projet, épargne, remboursement, intérêt, fiabilité, remarque)
  SOLDES       (réunion, membre, solde de secours noté AVANT le versement du jour)
  EMPRUNTS     (id, membre, date d'octroi, principal, intérêt, durée, statut, remarque)
  RBT_LIEN     (prêt, réunion, montant)
  SORTIES      (réunion, bénéficiaire, montant, nature, motif, fiabilité)
Les réglages propres à une association (report d'ouverture, résolutions, rattachements)
se passent dans un fichier JSON facultatif (--complements).
"""
import argparse
import json
import re
import runpy
import sys
from datetime import date

CAISSES = ["plat", "secours", "projet", "epargne"]
DECEDES_MOTS = ("décédé", "decede", "décès")


def categorie(c):
    return "titulaire" if c.lower().startswith("titulaire") else "enfant"


def convertir(d, comp):
    reunions_src = sorted(d["REUNIONS"], key=lambda r: r[1])
    date_de = {r[0]: r[1] for r in reunions_src}
    inconnus = set(comp.get("membres_inconnus", []))

    membres = []
    for mid, nom, app, cat, foyer, rem in d["MEMBRES"]:
        statut = "actif"
        if any(m in (rem or "").lower() for m in DECEDES_MOTS):
            statut = "decede"
        if mid in inconnus:
            statut = "inactif"
        membres.append({"id": mid, "nom": nom, "appellation": app, "categorie": categorie(cat),
                        "foyer": "" if foyer == "?" else foyer, "statut": statut, "remarque": rem or ""})
    for nm in comp.get("nouveaux_membres", []):
        membres.append({"statut": "actif", "foyer": "", "remarque": "", **nm})
    # Corrections de rattachement : (réunion, membre lu, membre réel)
    remap = {(r, a): b for r, a, b in comp.get("rattachements", [])}
    if remap:
        d = dict(d)
        d["C"] = {rid: [((remap.get((rid, l[0]), l[0]),) + tuple(l[1:])) for l in lignes] for rid, lignes in d["C"].items()}

    odj = comp.get("ordre_du_jour", ["Annonces", "Prière et chant", "Compte rendu", "Rappel des résolutions", "Finances", "Divers"])
    reunions = []
    for rid, dt, hote, fin, photos, rem in reunions_src:
        reunions.append({
            "id": rid, "date": dt, "hote": "" if hote.startswith("Non pr") else hote, "lieu": "",
            "debut": "", "fin": "" if fin in ("—", "-", "") else fin.replace("h", ":"),
            "statut": "cloturee", "presences": {}, "annonces": {},
            "ordreDuJour": [{"texte": t, "fait": True} for t in odj],
            "pv": "Importé du cahier manuscrit (" + photos + ")." + (" " + rem if rem else "")
                  + " Les présences n'étaient pas relevées dans le cahier.",
        })

    mouvements = []

    def mv(**k):
        mouvements.append({"mode": "especes", **k})

    # Prêts
    caisse_pret = comp.get("caisse_pret", {})
    emprunts = []
    reunion_du_pret = comp.get("reunion_du_pret", {})
    for pid, mid, octroi, principal, interet, duree, statut, rem in d["EMPRUNTS"]:
        rid = reunion_du_pret.get(pid)
        dt = date_de.get(rid) or comp.get("date_pret", {}).get(pid) or (octroi if re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(octroi)) else comp.get("date_prets_anterieurs", "2025-12-31"))
        emprunts.append({
            "id": pid, "membreId": mid, "reunionId": rid, "date": dt, "principal": principal, "interet": interet or 0,
            "echeance": comp.get("echeance", {}).get(pid, ""), "avaliste": comp.get("avaliste", {}).get(pid, ""),
            "statut": "en_cours", "caisse": caisse_pret.get(pid, "epargne"),
            "remarque": "; ".join(x for x in [duree, statut, rem] if x),
        })
        if rid:  # prêt accordé pendant la période importée : sortie de caisse
            mv(id="pr_" + pid, reunionId=rid, date=dt, membreId=mid, caisse=caisse_pret.get(pid, "epargne"),
               montant=principal, sens="sortie", nature="pret", empruntId=pid, motif="Prêt accordé")
    for pid, interet in comp.get("interets_dus", {}).items():
        for e in emprunts:
            if e["id"] == pid:
                e["interet"] = interet
    pret_de = {e["id"]: e for e in emprunts}

    liens = {}
    for pid, rid, montant in d["RBT_LIEN"]:
        liens[(rid, pret_de[pid]["membreId"])] = pid

    def pret_avec_interet(mid, rid):
        candidats = [e for e in emprunts if e["membreId"] == mid and e["interet"] and e["date"] <= date_de[rid]]
        return sorted(candidats, key=lambda e: e["date"])[-1]["id"] if candidats else None

    # Cotisations, remboursements, intérêts (identifiants identiques à ceux de la grille de saisie)
    for rid, lignes in d["C"].items():
        dt = date_de[rid]
        for mid, plat, sec, proj, ep, rbt, inte, fiab, rem in lignes:
            motif = rem or ""
            for col, val in zip(CAISSES, (plat, sec, proj, ep)):
                if val:
                    mv(id=f"c_{rid}_{mid}_{col}", reunionId=rid, date=dt, membreId=mid, caisse=col, montant=val,
                       sens="entree", nature="cotisation", motif=motif if col == "epargne" or fiab != "Bonne" else "")
            if rbt:
                pid = liens.get((rid, mid))
                caisse = pret_de[pid]["caisse"] if pid else "epargne"
                mv(id=f"rb_{rid}_{mid}", reunionId=rid, date=dt, membreId=mid, caisse=caisse, montant=rbt,
                   sens="entree", nature="remboursement", empruntId=pid, motif=motif)
            if inte:
                mv(id=f"in_{rid}_{mid}", reunionId=rid, date=dt, membreId=mid, caisse="interet", montant=inte,
                   sens="entree", nature="interet", empruntId=pret_avec_interet(mid, rid), motif=motif)

    # Remboursements confirmés hors cahier : liés à une réunion où le cahier n'écrit aucun remboursement du membre
    rbt_ecrits = {(rid, l[0]) for rid, lignes in d["C"].items() for l in lignes if l[5]}
    for pid, rid, montant in d["RBT_LIEN"]:
        mid = pret_de[pid]["membreId"]
        if (rid, mid) not in rbt_ecrits:
            mv(id=f"rb_{rid}_{mid}_{pid}", reunionId=rid, date=date_de[rid], membreId=mid, caisse=pret_de[pid]["caisse"],
               montant=montant, sens="entree", nature="remboursement", empruntId=pid,
               motif="Remboursement confirmé par l'association (non écrit dans le cahier)")

    # Sorties (aides, ajustements)
    for i, (rid, ben, montant, nature, motif, fiab) in enumerate(d["SORTIES"], 1):
        mv(id=f"s_{rid}_{i:02d}", reunionId=rid, date=date_de[rid], membreId=None if ben in inconnus else ben,
           caisse=comp.get("caisse_sorties", "secours"), montant=montant, sens="sortie",
           nature="aide" if nature.lower().startswith("aide") else "ajustement",
           motif=motif + ("" if fiab == "Bonne" else f" (fiabilité {fiab.lower()})"))

    # Épargne reconduite par membre (la part laissée à la cassation de l'année précédente).
    rm = comp.get("reports_membres", {})
    if rm:
        r0 = reunions_src[0][0]
        for mid, montant in rm.get("montants", {}).items():
            if montant:
                mv(id=f"report_ep_{mid}", reunionId=r0, date=date_de[r0], membreId=mid, caisse=rm.get("caisse", "epargne"),
                   montant=montant, sens="entree", nature="report", motif=rm.get("motif", "Épargne reconduite de l'année précédente"))
    attribue = sum(rm.get("montants", {}).values()) if rm else 0

    # Reports d'ouverture (soldes de caisse connus au début de la période). Pour la caisse
    # d'épargne, la part déjà attribuée aux membres ci-dessus est déduite.
    for i, r in enumerate(comp.get("reports", []), 1):
        montant = r["montant"] - (attribue if r["caisse"] == rm.get("caisse", "epargne") and rm else 0)
        if montant > 0:
            mv(id=f"report_{i:02d}", reunionId=r["reunion"], date=date_de[r["reunion"]], membreId=None,
               caisse=r["caisse"], montant=montant, sens="entree", nature="report",
               motif=r["motif"] + (" (part non attribuée à un membre)" if attribue else ""))

    # Soldes de secours : on aligne le compte de chaque membre sur le solde noté dans le cahier
    # (en principe noté avant le versement du jour ; s'il correspond déjà au solde après le
    # versement, rien n'est ajusté). L'écart devient une « part imputée ».
    def solde_avant(mid, rid, apres=False):
        dt = date_de[rid]
        s = 0
        for m in mouvements:
            if m.get("membreId") != mid or m["caisse"] != "secours":
                continue
            avant = m["date"] < dt or (m["date"] == dt and (apres or m["sens"] == "imputation"))
            if not avant:
                continue
            s += m["montant"] if m["sens"] == "entree" else -m["montant"] if m["sens"] == "imputation" else 0
        return s

    premiere = reunions_src[0][0]
    for rid, mid, note in sorted(d["SOLDES"], key=lambda x: date_de[x[0]]):
        ecart = solde_avant(mid, rid) - note
        if ecart and solde_avant(mid, rid, apres=True) != note:
            mv(id=f"aj_{rid}_{mid}", reunionId=rid, date=date_de[rid], membreId=mid, caisse="secours", montant=ecart,
               sens="imputation", nature="report" if rid == premiere else "ajustement",
               motif=("Solde de secours reporté du cahier" if rid == premiere
                      else "Alignement sur le solde de secours noté dans le cahier"))

    resolutions = [{"id": f"res{i:02d}", **r} for i, r in enumerate(comp.get("resolutions", []), 1)]

    return {
        "format": "db_meet", "version": 1, "exporteLe": date.today().isoformat(),
        "association": {"parametres": comp.get("parametres", {})},
        "membres": membres, "reunions": reunions, "mouvements": mouvements,
        "emprunts": emprunts, "resolutions": resolutions, "paiements": [],
        # Identifiants d'un import précédent à effacer (corrections du cahier).
        **({"supprimer": comp["supprimer"]} if comp.get("supprimer") else {}),
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("data_py")
    ap.add_argument("sortie")
    ap.add_argument("--complements", help="JSON : reports, résolutions, rattachements des prêts…")
    a = ap.parse_args()
    d = runpy.run_path(a.data_py)
    comp = json.load(open(a.complements, encoding="utf-8")) if a.complements else {}
    res = convertir(d, comp)
    with open(a.sortie, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    print(f"{len(res['membres'])} membres, {len(res['reunions'])} réunions, {len(res['mouvements'])} mouvements, "
          f"{len(res['emprunts'])} prêts, {len(res['resolutions'])} résolutions → {a.sortie}", file=sys.stderr)


if __name__ == "__main__":
    main()
