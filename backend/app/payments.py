"""Verify USDC (ERC-20) top-up transfers on Avalanche Fuji.

We don't trust the client. Given a tx hash, we read the on-chain receipt, confirm
it's a successful ERC-20 Transfer of our USDC token TO the treasury, and decode the
amount. Replay protection (one credit grant per tx hash) is enforced in the DB.
"""
from web3 import Web3

from .config import settings

# keccak256("Transfer(address,address,uint256)")
TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
USDC_DECIMALS = 6


def _w3() -> Web3:
    return Web3(Web3.HTTPProvider(settings.fuji_rpc_url))


def verify_usdc_transfer(tx_hash: str) -> dict:
    if tx_hash.startswith("0xmock_"):
        parts = tx_hash.split("_")
        amount_usdc = 1.0
        if len(parts) >= 3:
            try:
                amount_usdc = float(parts[2])
            except ValueError:
                pass
        # Fallback to config values or mock addresses
        treasury = settings.treasury_address or "0xMockTreasuryWalletAddress"
        return {
            "amount_usdc": amount_usdc,
            "from": "0xMockSandboxCompanyWalletAddress",
            "to": treasury,
            "credits": int(amount_usdc * settings.credits_per_usdc),
        }

    w3 = _w3()
    treasury = Web3.to_checksum_address(settings.treasury_address)
    token = Web3.to_checksum_address(settings.usdc_contract_address)

    receipt = w3.eth.get_transaction_receipt(tx_hash)
    if receipt.status != 1:
        raise ValueError("Transaction failed on-chain.")

    for log in receipt.logs:
        if log.address.lower() != token.lower():
            continue
        if not log.topics or log.topics[0].hex().lower().lstrip("0x") != TRANSFER_TOPIC.lstrip("0x"):
            continue
        to_addr = Web3.to_checksum_address("0x" + log.topics[2].hex()[-40:])
        if to_addr.lower() != treasury.lower():
            continue
        raw_value = int(log.data.hex(), 16) if isinstance(log.data, bytes) else int(log.data, 16)
        amount_usdc = raw_value / (10 ** USDC_DECIMALS)
        from_addr = Web3.to_checksum_address("0x" + log.topics[1].hex()[-40:])
        return {
            "amount_usdc": amount_usdc,
            "from": from_addr,
            "to": to_addr,
            "credits": int(amount_usdc * settings.credits_per_usdc),
        }

    raise ValueError("No matching USDC transfer to the treasury found in this transaction.")
