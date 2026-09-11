import os
import sys
from web3 import Web3
import solcx
from eth_account import Account
import secrets
import json

# Setup Fuji Testnet connection
w3 = Web3(Web3.HTTPProvider('https://api.avax-test.network/ext/bc/C/rpc'))

if not w3.is_connected():
    print("Error connecting to Avalanche Fuji testnet")
    sys.exit(1)

# Ensure solc 0.8.20 is installed
try:
    solcx.install_solc('0.8.20')
except Exception as e:
    print(f"Error installing solc: {e}")
    sys.exit(1)

# Check if we have a private key saved, otherwise generate one
pk_file = '.deployer_key'
if os.path.exists(pk_file):
    with open(pk_file, 'r') as f:
        private_key = f.read().strip()
else:
    private_key = "0x" + secrets.token_hex(32)
    with open(pk_file, 'w') as f:
        f.write(private_key)
    print("Generated new deployer account.")

account = Account.from_key(private_key)
print(f"Deployer Address: {account.address}")

# Check balance
balance = w3.eth.get_balance(account.address)
print(f"Balance: {w3.from_wei(balance, 'ether')} AVAX")

if balance == 0:
    print(f"\n[!] INSUFFICIENT FUNDS")
    print(f"Please fund the deployer address with test AVAX at: https://faucet.avax.network/")
    print(f"Address: {account.address}")
    print(f"Run this script again after funding.")
    sys.exit(1)

print("Compiling contract...")
with open('contracts/MockUSDC.sol', 'r') as f:
    source = f.read()

compiled = solcx.compile_source(
    source,
    output_values=['abi', 'bin'],
    solc_version='0.8.20'
)

contract_id, contract_interface = compiled.popitem()
abi = contract_interface['abi']
bytecode = contract_interface['bin']

MockUSDC = w3.eth.contract(abi=abi, bytecode=bytecode)

print("Deploying contract to Avalanche Fuji...")
construct_txn = MockUSDC.constructor().build_transaction({
    'from': account.address,
    'nonce': w3.eth.get_transaction_count(account.address),
    'gasPrice': w3.eth.gas_price,
})

signed = w3.eth.account.sign_transaction(construct_txn, private_key=private_key)
tx_hash = w3.eth.send_raw_transaction(signed.raw_transaction)

print(f"Transaction hash: {tx_hash.hex()}")
print("Waiting for receipt...")
tx_receipt = w3.eth.wait_for_transaction_receipt(tx_hash)

contract_address = tx_receipt.contractAddress
print(f"\nSUCCESS! Contract deployed at: {contract_address}")
print(f"Treasury Address will be: {account.address}")

# Update the environment files
def update_env(file_path, replacements):
    if not os.path.exists(file_path):
        return
    with open(file_path, 'r') as f:
        content = f.read()
    
    for key, val in replacements.items():
        import re
        if re.search(rf"^{key}=.*$", content, flags=re.MULTILINE):
            content = re.sub(rf"^{key}=.*$", f"{key}={val}", content, flags=re.MULTILINE)
        else:
            content += f"\n{key}={val}"
        
    with open(file_path, 'w') as f:
        f.write(content)

update_env('backend/.env', {
    'USDC_CONTRACT_ADDRESS': contract_address,
    'TREASURY_ADDRESS': account.address
})

update_env('frontend/.env.local', {
    'NEXT_PUBLIC_USDC_ADDRESS': contract_address,
    'NEXT_PUBLIC_TREASURY_ADDRESS': account.address
})

print("\nEnvironment files updated successfully! Please restart the backend and frontend servers.")
