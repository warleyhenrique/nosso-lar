#!/usr/bin/env bash
# Cria o volume cifrado (LUKS2) dos dados num grupo LVM com espaço livre.
# Roda uma vez só. Uso: sudo bash criar-disco.sh <grupo> <tamanho>   (ex.: ubuntu-vg 25G)
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "Uso: sudo bash $0 <grupo-lvm> <tamanho>   (ex.: ubuntu-vg 25G)" >&2
  exit 1
fi
[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }

grupo=$1
tamanho=$2
volume=lar-cifrado
dispositivo=/dev/$grupo/$volume
mapa=lar-dados
pasta=/srv/lar

if lvs "$grupo/$volume" >/dev/null 2>&1; then
  if cryptsetup isLuks "$dispositivo"; then
    echo "O volume $dispositivo já existe. Nada foi feito. Para abrir: destravar.sh" >&2
  else
    echo "$dispositivo existe mas não está cifrado. Confira e apague com: sudo lvremove $grupo/$volume" >&2
  fi
  exit 1
fi
if mountpoint -q "$pasta" || [[ -n $(ls -A "$pasta" 2>/dev/null) ]]; then
  echo "$pasta já está em uso. Nada foi feito." >&2
  exit 1
fi

vgs "$grupo"
echo "Vou criar $dispositivo com $tamanho, cifrado, e montar em $pasta."
read -r -p "Digite CRIAR para continuar: " resposta
[[ $resposta == CRIAR ]] || { echo "Cancelado."; exit 1; }

lvcreate -L "$tamanho" -n "$volume" "$grupo"
# Se não chegar até o sistema de arquivos, o volume recém-criado é removido para dar para rodar de novo.
trap 'cryptsetup close "$mapa" 2>/dev/null || true; lvremove -y "$grupo/$volume"' EXIT
echo "Agora a frase do disco. Anote no papel: sem ela os dados se perdem."
cryptsetup luksFormat --type luks2 "$dispositivo"
cryptsetup open "$dispositivo" "$mapa"
mkfs.ext4 -L lar-dados "/dev/mapper/$mapa"
trap - EXIT

# A pasta vazia fica imutável: com o disco travado, ninguém grava nela.
mkdir -p "$pasta"
chattr +i "$pasta"
mount "/dev/mapper/$mapa" "$pasta"
mkdir -p "$pasta/pgdata" "$pasta/traefik-certs" "$pasta/ntfy-cache" "$pasta/backup-status"
install -d -m 700 "$pasta/files" "$pasta/secrets" "$pasta/backup-work"
# Quem grava os arquivos é a API, que roda como o usuário 1000 (o `node` da imagem).
chown 1000:1000 "$pasta/files"
# Onde o HD do backup será montado; fica fora do disco cifrado.
mkdir -p /var/lib/lar/hd/backup-casa

echo "Pronto. $pasta está montada."
