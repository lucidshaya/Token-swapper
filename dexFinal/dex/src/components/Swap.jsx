// Swap.js (fixed transaction logic, added BigNumber for precision, improved error handling, removed redundant sendTransaction)
import React, { useState, useEffect, useCallback } from "react";
import { Input, Popover, Radio, Modal, message } from "antd";
import {
  ArrowDownOutlined,
  DownOutlined,
  SettingOutlined,
} from "@ant-design/icons";
import tokenList from "../tokenList.json";
import axios from "axios";
import { useContractRead, useContractWrite, useWaitForTransaction } from "wagmi";
import { parseUnits, BigNumber } from "ethers/lib/utils";

// ERC20 ABI (minimal for allowance and approve)
const ERC20_ABI = [
  {
    constant: true,
    inputs: [
      { name: "_owner", type: "address" },
      { name: "_spender", type: "address" },
    ],
    name: "allowance",
    outputs: [{ name: "", type: "uint256" }],
    type: "function",
  },
  {
    constant: false,
    inputs: [
      { name: "_spender", type: "address" },
      { name: "_value", type: "uint256" },
    ],
    name: "approve",
    outputs: [{ name: "", type: "bool" }],
    type: "function",
  },
];

// Uniswap V2 Router ABI (minimal for swapExactTokensForTokens)
const UNISWAP_V2_ROUTER_ABI = [
  {
    inputs: [
      { name: "amountIn", type: "uint256" },
      { name: "amountOutMin", type: "uint256" },
      { name: "path", type: "address[]" },
      { name: "to", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    name: "swapExactTokensForTokens",
    outputs: [{ name: "amounts", type: "uint256[]" }],
    stateMutability: "nonpayable",
    type: "function",
  },
];

const UNISWAP_V2_ROUTER_ADDRESS = "0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D";

function Swap(props) {
  const { address, isConnected } = props;
  const [messageApi, contextHolder] = message.useMessage();
  const [slippage, setSlippage] = useState(2.5);
  const [tokenOneAmount, setTokenOneAmount] = useState(null);
  const [tokenTwoAmount, setTokenTwoAmount] = useState(null);
  const [tokenOne, setTokenOne] = useState(tokenList[0]);
  const [tokenTwo, setTokenTwo] = useState(tokenList[1]);
  const [isOpen, setIsOpen] = useState(false);
  const [changeToken, setChangeToken] = useState(1);
  const [prices, setPrices] = useState(null);
  const [txHash, setTxHash] = useState(null);

  const { data: allowanceData } = useContractRead({
    address: tokenOne.address,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [address, UNISWAP_V2_ROUTER_ADDRESS],
    enabled: !!address && !!tokenOne.address,
  });

  const { writeAsync: approveToken } = useContractWrite({
    address: tokenOne.address,
    abi: ERC20_ABI,
    functionName: "approve",
  });

  const { writeAsync: swapTokens } = useContractWrite({
    address: UNISWAP_V2_ROUTER_ADDRESS,
    abi: UNISWAP_V2_ROUTER_ABI,
    functionName: "swapExactTokensForTokens",
  });

  const { isLoading, isSuccess } = useWaitForTransaction({
    hash: txHash,
  });

  function handleSlippageChange(e) {
    setSlippage(e.target.value);
  }

  function changeAmount(e) {
    const value = e.target.value;
    setTokenOneAmount(value);
    if (value && prices) {
      setTokenTwoAmount((value * prices.ratio).toFixed(2));
    } else {
      setTokenTwoAmount(null);
    }
  }

  function switchTokens() {
    setPrices(null);
    setTokenOneAmount(null);
    setTokenTwoAmount(null);
    const one = tokenOne;
    const two = tokenTwo;
    setTokenOne(two);
    setTokenTwo(one);
    fetchPrices(two.address, one.address);
  }

  function openModal(asset) {
    setChangeToken(asset);
    setIsOpen(true);
  }

  function modifyToken(i) {
    setPrices(null);
    setTokenOneAmount(null);
    setTokenTwoAmount(null);
    if (changeToken === 1) {
      setTokenOne(tokenList[i]);
      fetchPrices(tokenList[i].address, tokenTwo.address);
    } else {
      setTokenTwo(tokenList[i]);
      fetchPrices(tokenOne.address, tokenList[i].address);
    }
    setIsOpen(false);
  }

  const fetchPrices = useCallback(async (one, two) => {
    try {
      console.log(`Fetching prices for tokens: ${one}, ${two}`);
      const res = await axios.get(`http://localhost:3001/tokenPrice`, {
        params: { addressOne: one, addressTwo: two },
      });
      setPrices(res.data);
    } catch (error) {
      console.error("Error fetching prices:", error.response?.data || error.message);
      messageApi.error(
        error.response?.data?.error || "Failed to fetch token prices. Please try again."
      );
    }
  }, [messageApi]);

  async function fetchDexSwap() {
    try {
      if (!tokenOneAmount || isNaN(tokenOneAmount)) {
        messageApi.error("Please enter a valid amount");
        return;
      }

      if (tokenOne.address === tokenTwo.address) {
        messageApi.error("Cannot swap the same token");
        return;
      }

      const amountIn = parseUnits(tokenOneAmount, tokenOne.decimals);
      const amountInBN = BigNumber.from(amountIn);
      const allowanceBN = allowanceData ? BigNumber.from(allowanceData) : BigNumber.from(0);

      // Check allowance
      if (allowanceBN.lt(amountInBN)) {
        messageApi.info("Approving token for swap...");
        const approveTx = await approveToken({
          args: [UNISWAP_V2_ROUTER_ADDRESS, amountIn],
        });
        setTxHash(approveTx.hash);
        return;
      }

      // Calculate amountOutMin with slippage
      const amountOut = tokenOneAmount * prices.ratio;
      const amountOutMinRaw = amountOut * (1 - slippage / 100);
      const amountOutMin = parseUnits(amountOutMinRaw.toFixed(tokenTwo.decimals), tokenTwo.decimals);

      // Perform swap
      messageApi.info("Initiating swap...");
      const deadline = Math.floor(Date.now() / 1000) + 60 * 20; // 20 minutes from now
      const swapTx = await swapTokens({
        args: [
          amountIn,
          amountOutMin,
          [tokenOne.address, tokenTwo.address],
          address,
          deadline,
        ],
      });
      setTxHash(swapTx.hash);

      // Update tokenTwoAmount
      setTokenTwoAmount(amountOutMinRaw.toFixed(2));
    } catch (error) {
      console.error("Error in fetchDexSwap:", error.message, error);
      messageApi.error("Failed to process swap. Please try again.");
    }
  }

  useEffect(() => {
    fetchPrices(tokenList[0].address, tokenList[1].address);
  }, [fetchPrices]);

  useEffect(() => {
    messageApi.destroy();
    if (isLoading) {
      messageApi.open({
        type: "loading",
        content: "Transaction is Pending...",
        duration: 0,
      });
    }
  }, [isLoading, messageApi]);

  useEffect(() => {
    messageApi.destroy();
    if (isSuccess) {
      messageApi.open({
        type: "success",
        content: "Transaction Successful",
        duration: 1.5,
      });
      setTxHash(null); // Reset for next tx
    } else if (txHash) {
      messageApi.open({
        type: "error",
        content: "Transaction Failed",
        duration: 1.5,
      });
      setTxHash(null);
    }
  }, [isSuccess, messageApi, txHash]);

  const settings = (
    <>
      <div>Slippage Tolerance</div>
      <div>
        <Radio.Group value={slippage} onChange={handleSlippageChange}>
          <Radio.Button value={0.5}>0.5%</Radio.Button>
          <Radio.Button value={2.5}>2.5%</Radio.Button>
          <Radio.Button value={5}>5.0%</Radio.Button>
        </Radio.Group>
      </div>
    </>
  );

  return (
    <>
      {contextHolder}
      <Modal
        open={isOpen}
        footer={null}
        onCancel={() => setIsOpen(false)}
        title="Select a token"
      >
        <div className="modalContent">
          {tokenList?.map((e, i) => {
            return (
              <div
                className="tokenChoice"
                key={i}
                onClick={() => modifyToken(i)}
              >
                <img src={e.img} alt={e.ticker} className="tokenLogo" />
                <div className="tokenChoiceNames">
                  <div className="tokenName">{e.name}</div>
                  <div className="tokenTicker">{e.ticker}</div>
                </div>
              </div>
            );
          })}
        </div>
      </Modal>
      <div className="tradeBox">
        <div className="tradeBoxHeader">
          <h4>Swap</h4>
          <Popover
            content={settings}
            title="Settings"
            trigger="click"
            placement="bottomRight"
          >
            <SettingOutlined className="cog" />
          </Popover>
        </div>
        <div className="inputs">
          <Input
            placeholder="0"
            value={tokenOneAmount}
            onChange={changeAmount}
            disabled={!prices}
          />
          <Input placeholder="0" value={tokenTwoAmount} disabled={true} />
          <div className="switchButton" onClick={switchTokens}>
            <ArrowDownOutlined className="switchArrow" />
          </div>
          <div className="assetOne" onClick={() => openModal(1)}>
            <img src={tokenOne.img} alt="assetOneLogo" className="assetLogo" />
            {tokenOne.ticker}
            <DownOutlined />
          </div>
          <div className="assetTwo" onClick={() => openModal(2)}>
            <img src={tokenTwo.img} alt="assetOneLogo" className="assetLogo" />
            {tokenTwo.ticker}
            <DownOutlined />
          </div>
        </div>
        <div
          className="swapButton"
          disabled={!tokenOneAmount || !isConnected || isLoading}
          onClick={fetchDexSwap}
        >
          Swap
        </div>
      </div>
    </>
  );
}

export default Swap;