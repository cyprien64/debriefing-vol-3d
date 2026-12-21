# Débriefing de vol 3D

Site statique qui rejoue une trace GPS de vol VFR sur le relief et la compare à la nav prévue. La trace reste dans le navigateur ; le fond de carte et le relief sont téléchargés chez leurs fournisseurs (IGN, Amazon), qui peuvent deviner le couloir survolé. Outil d'entraînement et d'analyse : il ne remplace aucun document officiel.

- `js/trace.js` lit GPX, KML, IGC, CSV et `.fpl` ; `js/analyse.js` calcule ; `js/relief.js` lit l'altitude du sol.
- `js/vue3d.js` dessine la 3D (MapLibre et une couche WebGL) ; `js/profil.js` le profil ; `js/app.js` relie la page.
- `js/demo.js` fabrique le vol de démonstration, entièrement inventé.
- Tests : `npm test` (Node 22, aucune dépendance). Essai local : `python3 -m http.server`, puis http://localhost:8000.
- Sources : relief Tilezen / Mapzen, fonds IGN, terrains OurAirports (domaine public, non officiel), MapLibre GL JS (BSD-3-Clause, `lib/maplibre/`).
