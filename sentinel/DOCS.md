# Sentinel

## Première utilisation

Ouvre **Configuration**. L’adresse de la box est facultative, mais elle permet de distinguer une perte locale d’une perte plus loin sur le trajet. Sur un Mac connecté au même réseau que le Pi, regarde **Réglages Système → Réseau → Wi-Fi ou Ethernet → Détails → TCP/IP → Routeur**. Vérifie que la passerelle correspond bien au réseau du Pi avant de reporter son IPv4.

| Option | Valeur initiale | Rôle |
| --- | --- | --- |
| Adresse de la box | `off` | IPv4 locale de la box testée en ICMP. Laisser désactivé si elle ne répond jamais au ping. |
| Cibles Internet | `1.1.1.1` et `8.8.8.8` | Deux IPv4 distinctes. Choisir des cibles qui répondent au mode sélectionné. |
| Serveur DNS | `auto` | Résolveur IPv4 du conteneur. Saisir une IPv4 pour tester directement un résolveur, ou `off` pour désactiver. |
| Test Internet | `ping` | ICMP par défaut. Choisir `tcp` pour mesurer l’établissement d’une connexion au port 443 si ICMP est filtré. |
| Seuil de latence | `100` | Alerte en millisecondes, réglable de 10 à 700. |

Après changement, enregistre et redémarre Sentinel. L’historique conserve les anciennes mesures jusqu’à expiration. Après un changement de cible ou de protocole, laisse passer 24 h avant de comparer deux journées.

## Comprendre les indicateurs

Chaque seconde, Sentinel teste les deux cibles en parallèle avec une attente de 800 ms par cible. Le test DNS envoie une requête A pour `example.org` toutes les 15 secondes. Il ne modifie aucun réglage DNS ou DHCP. Le mode TCP effectue seulement la connexion, sans échange HTTP.

- **Disponibilité Internet** — proportion des secondes mesurées pendant lesquelles au moins une cible répond. Les périodes sans mesure exploitable restent exclues. Une réponse ne garantit pas que tous les sites fonctionnent.
- **Microcoupures** — séries terminées de 1 à 60 secondes consécutives sans réponse des deux cibles. Une interruption de collecte coupe une série. Une perte de moins d’une seconde peut passer inaperçue.
- **Latence moyenne** — moyenne de la réponse Internet la plus rapide de chaque seconde réussie. Le temps DNS et le ping de la box sont séparés.
- **Incident le plus long** — durée observée dans la fenêtre de 24 h, y compris les coupures longues et en cours. Les intervalles sont estimés à la seconde.
- **Origine probable** — comparaison de la dernière minute ou de la dernière coupure observée avec les réponses de la box. Une perte simultanée suggère un problème local ou de box si celle-ci répond habituellement. Une box joignable oriente vers le trajet Internet. Ces indices ne prouvent pas la responsabilité d’un appareil ou du fournisseur.

Les périodes de 5 min, 1 h et 24 h changent uniquement le graphique. Chaque point affiche la moyenne sur 1, 12 ou 288 secondes. Touche le point pour voir son maximum et le nombre de pertes. Le rouge signale les pertes, le violet les signalements.

## Je viens de laguer

Clique dès que tu ressens un ralentissement. Le serveur date le clic à réception et conserve le bilan des 60 secondes précédentes, avec la couverture, les pertes, le pic et une hypothèse. Si le réseau entre le téléphone et le Pi est coupé, attends le retour de la connexion. Les clics à moins de trois secondes d’intervalle sont regroupés. Déplie la ligne du journal pour retrouver le bilan.

Les mesures partent du Pi. Pour isoler le Wi-Fi d’un PC, il faut aussi mesurer depuis ce PC pendant l’incident. Un Pi en Ethernet constitue un bon témoin. En Wi-Fi, il inclut sa propre liaison radio dans ses mesures.

## Données et accès

Les mesures sont locales dans `/data/sentinel.sqlite3`. La fenêtre affichée est de 24 h pour les sondes et 30 jours pour les signalements. Le nettoyage tourne toutes les dix minutes. Le journal présente les 20 dernières coupures et les 50 derniers signalements de ces périodes. Les mesures sont validées par lots de 15 secondes et à l’arrêt normal. Les signalements sont validés dès le clic. Prévois une sauvegarde de l’application avant une désinstallation.

L’interface passe exclusivement par [Ingress](https://contributors.home-assistant.io/apps/guides/ingress/). Aucun port n’est publié sur le réseau local. La capacité `NET_RAW` sert au ping. L’application n’a besoin d’aucun accès à la configuration de Home Assistant, aux API de contrôle du Supervisor ou au moteur Docker.

## Dépannage

- **Absente de la boutique** — vérifie le dossier `local_apps/sentinel/config.yaml`, puis recherche les mises à jour. Regarde **Paramètres → Système → Journaux → Supervisor**.
- **Échec de démarrage** — consulte l’onglet **Journal** de Sentinel et vérifie les adresses IPv4, le mode et le seuil.
- **Deux cibles injoignables en continu** — vérifie Internet depuis le réseau du Pi et teste le mode TCP. Si une seule cible reste muette, change-la pour conserver deux témoins.
- **DNS sans réponse** — vérifie l’adresse du résolveur et l’accès en UDP sur le port 53. Le réglage `auto` suit le DNS du conteneur, qui peut différer de celui du PC.
- **Accès direct refusé** — ouvre Sentinel depuis la barre latérale ou la page de l’application dans Home Assistant.
