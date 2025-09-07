set -e

echo "=========================================="
echo " DÉPLOIEMENT INFRASTRUCTURE DEVOPS"
echo "=========================================="

source ~/ansible-venv/bin/activate

echo "Test de connectivité..."
ansible -i inventory.yml all -m ping --one-line

echo " Vérification syntaxe..."
ansible-playbook -i inventory.yml playbook.yml --syntax-check

echo " Lancement du déploiement..."
ansible-playbook -i inventory.yml playbook.yml -v --ask-become-pass

echo "Déploiement terminé !"
echo "GLPI : http://192.168.100.10:8080/glpi"
echo "Zabbix : http://192.168.100.30/zabbix"




