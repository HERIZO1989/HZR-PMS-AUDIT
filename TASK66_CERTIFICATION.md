# TASK 66 — Onglet « Rapport d'activité » (journalier, mensuel, annuel)

## Besoin
Un onglet qui remplit automatiquement le rapport d'activité de l'hôtel (modèle « Rapport d'activité novembre 2026 ») à partir des données du système, avec un résultat exact et professionnel, relatif aux imports faits.

## Ce qui est livré
- Onglet **Rapport d'activité** (menu latéral ; droit `reservations.manage` ou `finance.manage`) avec trois vues :
  - **Mensuel** : tableau au format de la feuille RAP_ACT (une ligne par jour, mêmes colonnes) avec synthèse du mois (occupation, arrivées, départs, no-shows, CA facturé HT, taux des salles) ;
  - **Journalier** : indicateurs du jour, saisies du jour, no-shows, départs avec solde à encaisser ;
  - **Annuel** : un mois par ligne (occupation, ADR, RevPAR, TRevPAR, CA HT, mouvements, délogements, salles) et total.
- **Remplissage automatique par le système** : taux d'occupation (nuits occupées ÷ chambres disponibles), arrivées, départs, no-shows, annulations (hors doublons annulés à l'import), CA facturé HT et TTC (factures importées), taux des salles calculé à partir des salles saisies (une salle = 50 %, deux = 100 %).
- **Rubriques saisies par jour** (le système ne les connaît pas) : salles de réunion, clients fidèles, réservations directes, délogements, travaux, flux de demandes de tarifs, réclamations, évaluation de passation, problèmes techniques. Saisie directement dans le tableau, enregistrée en quittant la cellule.
- **Excel** : le mois se télécharge avec les feuilles **RAP_ACT** et **No show et non payées** aux colonnes exactes du modèle (ligne de moyenne / total, vrais nombres, jours sans calcul laissés vides) ; l'année se télécharge en synthèse.
- Migration `20261129000000_activity_notes.sql` : table `activity_notes` (une ligne par hôtel et par jour, RLS sans politique). Aucune table existante n'est modifiée.

## Vérification
- 14 tests unitaires (reconnaissance des noms de salles, taux des salles, une ligne par jour, taux du système, jours futurs vides, arrivées / départs / no-shows / annulations par date, CA par jour, saisies, cumuls pondérés, mois vide, synthèse annuelle, et relecture des classeurs Excel : feuilles, en-têtes exacts, valeurs, cellules vides, no-shows et départs non payés) ; `tsc` propre.
- Comparaison avec le rapport saisi à la main (taux % de CHB de novembre 2026) : du 07 au 14/11 l'écart est de quelques points (ex. 13/11 : 51,67 % des deux côtés) ; à partir du 15/11 le système donne beaucoup moins (23/11 : 5,8 % contre 65,8 %).

## Limites essentielles
- **Le taux d'occupation n'est exact que si les check-in et check-out sont à jour dans le PMS.** Depuis le 15/11 le check-in automatique n'a plus tourné et aucun check-out n'est fait : les clients présents ne comptent pas. Le mode « avec les confirmés » n'est pas utilisable (70 à 95 %, il compte des no-shows).
  La régularisation (check-out des départs, check-in des arrivées en retard, puis recalcul des indicateurs) est un préalable pour un mois de novembre exact.
- Les salles de réunion, clients fidèles et réservations directes ne sont pas des données du système (canal : « direct » pour toutes les réservations ; niveau de fidélité : « none » pour tous ; seules 4 lignes de salle en novembre dans les imports) : elles sont saisies.
- Les feuilles du modèle CAISSE, SITUATION, GOUVERNANTE, RESTAURANT et Client remisé sont des formulaires d'exploitation quotidiens : cette version génère RAP_ACT et No show et non payées.
- Dans « No show et non payées », la chambre d'un no-show n'est pas connue (jamais enregistré) : la référence de réservation est indiquée ; les départs non payés reposent sur les paiements saisis dans le PMS.

## Mise en production
Appliquer la migration SQL **avant** de fusionner (le déploiement ne les applique pas), puis fusionner.
